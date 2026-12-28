import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, notFound } from '../../http/errors';
import { currentPrice, type Interval } from './catalog';
import { planOf } from './entitlements';
import { salesAllowed } from './plans';
import { WebhookError, type BillingEvent, type PaymentProvider } from './provider';

const OPEN = ['pending', 'active', 'past_due'];

/** Inicia um checkout. A pessoa só vira assinante quando o provedor confirmar pelo webhook assinado. */
export async function startCheckout(db: Db, provider: PaymentProvider, user: { id: number }, input: { planSlug: 'plus'; interval: Interval }, now: Date) {
  if (!salesAllowed(provider.sandbox)) throw conflict('sales_not_open', 'As assinaturas ainda não estão abertas.');
  const price = currentPrice(db, input.planSlug, input.interval);
  if (!price) throw conflict('price_not_set', 'Este plano ainda não tem preço cadastrado.');
  const at = now.toISOString();
  const subId = transaction(db, () => {
    // Pendente abandonada e assinatura aberta cujo período já venceu não bloqueiam uma nova compra.
    db.prepare("UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND (status = 'pending' OR (status IN ('active', 'past_due') AND current_period_end <= ?))").run(at, user.id, at);
    const open = db.prepare(`SELECT id FROM subscriptions WHERE user_id = ? AND status IN ('active', 'past_due')`).get(user.id);
    if (open) throw conflict('already_subscribed', 'Você já tem uma assinatura ativa.');
    const tmp = `tmp_${Math.random().toString(36).slice(2)}`;
    return Number(db.prepare(`INSERT INTO subscriptions (user_id, plan_slug, price_id, status, provider, checkout_ref, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`)
      .run(user.id, input.planSlug, price.id, provider.name, tmp, at, at).lastInsertRowid);
  });
  try {
    const s = await provider.createCheckout({ subscriptionId: subId, userId: user.id, planSlug: input.planSlug, interval: input.interval, amountCents: price.amountCents, currency: price.currency });
    db.prepare('UPDATE subscriptions SET checkout_ref = ? WHERE id = ?').run(s.checkoutRef, subId);
    return { checkoutUrl: s.url, sandbox: provider.sandbox, price: { interval: price.interval, amountCents: price.amountCents, currency: price.currency } };
  } catch (e) {
    db.prepare("UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE id = ?").run(at, subId);
    throw new HttpError(502, 'payment_provider_error', 'Não foi possível iniciar o pagamento agora. Tente de novo em instantes.');
  }
}

export async function cancelSubscription(db: Db, provider: PaymentProvider, user: { id: number }, now: Date): Promise<void> {
  const s = db.prepare(`SELECT id, provider_sub_ref ref, cancel_at_period_end c FROM subscriptions WHERE user_id = ? AND status IN ('active', 'past_due') AND current_period_end > ?`).get(user.id, now.toISOString()) as { id: number; ref: string; c: number } | undefined;
  if (!s) throw notFound('Você não tem assinatura ativa.');
  if (s.c === 1) return; // já agendado: idempotente
  try { await provider.cancelSubscription(s.ref); } catch { throw new HttpError(502, 'payment_provider_error', 'Não foi possível cancelar agora. Tente de novo em instantes.'); }
  db.prepare('UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?').run(now.toISOString(), s.id);
}

type Sub = { id: number; user_id: number | null; status: string; current_period_end: string | null };
const bySub = (db: Db, provider: string, ref: string) => db.prepare('SELECT id, user_id, status, current_period_end FROM subscriptions WHERE provider = ? AND provider_sub_ref = ?').get(provider, ref) as Sub | undefined;

/** Aplica o evento ao estado local. Devolve um rótulo do resultado (gravado em billing_events). */
function apply(db: Db, provider: string, e: BillingEvent, now: Date): string {
  const at = now.toISOString();
  switch (e.type) {
    case 'checkout.completed': {
      const s = db.prepare('SELECT id, user_id, status, current_period_end FROM subscriptions WHERE provider = ? AND checkout_ref = ?').get(provider, e.checkoutRef) as Sub | undefined;
      if (!s) return 'ignored_unknown_checkout';
      if (s.status === 'active' || s.status === 'past_due') return 'ignored_already_active';
      if (s.user_id === null) return 'needs_manual_review'; // pagou depois de excluir a conta: um humano reembolsa
      const other = db.prepare(`SELECT 1 FROM subscriptions WHERE user_id = ? AND id <> ? AND status IN ('pending', 'active', 'past_due')`).get(s.user_id, s.id);
      // Pagamento de um checkout já expirado, com outro em aberto: não perdemos o fato, mas um humano decide (reembolso/ajuste).
      if (s.status === 'expired' && other) return 'needs_manual_review';
      if (s.status === 'pending' && other) db.prepare("UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND id <> ? AND status = 'pending'").run(at, s.user_id, s.id);
      db.prepare("UPDATE subscriptions SET status = 'active', provider_sub_ref = ?, current_period_end = ?, updated_at = ? WHERE id = ?").run(e.providerSubRef, e.periodEnd, at, s.id);
      return 'activated';
    }
    case 'invoice.paid': {
      const s = bySub(db, provider, e.providerSubRef); if (!s) return 'ignored_unknown_subscription';
      if (s.user_id === null) return 'needs_manual_review'; // cobrança de quem já excluiu a conta
      if (!['active', 'past_due'].includes(s.status)) return 'ignored_inactive';
      const end = s.current_period_end && s.current_period_end > e.periodEnd ? s.current_period_end : e.periodEnd; // nunca encurta o período
      db.prepare("UPDATE subscriptions SET status = 'active', current_period_end = ?, updated_at = ? WHERE id = ?").run(end, at, s.id);
      return 'renewed';
    }
    case 'invoice.payment_failed': {
      const s = bySub(db, provider, e.providerSubRef); if (!s) return 'ignored_unknown_subscription';
      if (s.status !== 'active') return 'ignored_inactive';
      db.prepare("UPDATE subscriptions SET status = 'past_due', updated_at = ? WHERE id = ?").run(at, s.id);
      return 'past_due';
    }
    case 'subscription.canceled': {
      const s = bySub(db, provider, e.providerSubRef); if (!s) return 'ignored_unknown_subscription';
      if (!['active', 'past_due'].includes(s.status)) return 'ignored_inactive';
      db.prepare("UPDATE subscriptions SET status = 'canceled', updated_at = ? WHERE id = ?").run(at, s.id); // o acesso segue até o fim do período pago
      return 'canceled';
    }
  }
}

/** Processa um webhook: assinatura verificada → deduplicada por (provedor, id do evento) → aplicada, tudo numa transação. */
export function handleWebhook(db: Db, provider: PaymentProvider, raw: Uint8Array, headers: Record<string, string | string[] | undefined>, now: Date): { duplicate: boolean; outcome: string } {
  let e: BillingEvent;
  try { e = provider.verifyWebhook(raw, headers, now); }
  catch (err) {
    if (err instanceof WebhookError) throw new HttpError(err.code === 'bad_payload' ? 400 : 401, err.code, err.message);
    throw err;
  }
  return transaction(db, () => {
    const ins = db.prepare("INSERT OR IGNORE INTO billing_events (provider, event_id, type, outcome, received_at) VALUES (?, ?, ?, 'processing', ?)").run(provider.name, e.id, e.type, now.toISOString());
    if (Number(ins.changes) === 0) return { duplicate: true, outcome: 'duplicate' };
    const outcome = apply(db, provider.name, e, now);
    db.prepare('UPDATE billing_events SET outcome = ? WHERE id = ?').run(outcome, Number(ins.lastInsertRowid));
    return { duplicate: false, outcome };
  });
}
