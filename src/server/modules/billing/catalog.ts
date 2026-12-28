import { transaction, type Db } from '../../db/connection';
import { HttpError, badRequest, forbidden } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Role } from '../../../shared/api';

export type Interval = 'month' | 'year';
export interface Price { id: number; planSlug: 'plus'; interval: Interval; amountCents: number; currency: 'BRL'; validFrom: string; validUntil: string | null }
interface Row { id: number; plan_slug: 'plus'; interval: Interval; amount_cents: number; currency: 'BRL'; valid_from: string; valid_until: string | null }
const toPrice = (r: Row): Price => ({ id: r.id, planSlug: r.plan_slug, interval: r.interval, amountCents: r.amount_cents, currency: r.currency, validFrom: r.valid_from, validUntil: r.valid_until });

/** Preço vigente (o aberto); `undefined` se o plano/intervalo ainda não tem preço cadastrado. */
export function currentPrice(db: Db, plan: 'plus', interval: Interval): Price | undefined {
  const r = db.prepare('SELECT * FROM prices WHERE plan_slug = ? AND interval = ? AND valid_until IS NULL').get(plan, interval) as Row | undefined;
  return r ? toPrice(r) : undefined;
}
export const currentPrices = (db: Db): Price[] => (db.prepare('SELECT * FROM prices WHERE valid_until IS NULL ORDER BY plan_slug, interval').all() as unknown as Row[]).map(toPrice);
export const priceHistory = (db: Db): Price[] => (db.prepare('SELECT * FROM prices ORDER BY plan_slug, interval, id DESC').all() as unknown as Row[]).map(toPrice);

/** Publica uma nova versão de preço: encerra a anterior e abre a nova, na mesma transação. Nunca edita linha antiga. */
export function publishPrice(db: Db, actor: { id: number; role: Role }, input: { planSlug: 'plus'; interval: Interval; amountCents: number }, now: Date): Price {
  if (!can(actor.role, 'billing:manage')) throw forbidden('Você não tem permissão para alterar preços.');
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 100_000_000) throw badRequest('invalid_amount', 'Valor inválido (centavos, inteiro positivo).');
  return transaction(db, () => {
    const cur = currentPrice(db, input.planSlug, input.interval);
    // Linha do tempo monotônica: duas publicações no mesmo instante (ou relógio que voltou) nunca geram intervalo vazio.
    const at = new Date(Math.max(now.getTime(), cur ? Date.parse(cur.validFrom) + 1 : 0)).toISOString();
    if (cur && cur.amountCents === input.amountCents) throw new HttpError(409, 'price_unchanged', 'Este já é o preço vigente.');
    if (cur) db.prepare('UPDATE prices SET valid_until = ? WHERE id = ?').run(at, cur.id);
    const id = Number(db.prepare('INSERT INTO prices (plan_slug, interval, amount_cents, valid_from, created_by) VALUES (?, ?, ?, ?, ?)').run(input.planSlug, input.interval, input.amountCents, at, actor.id).lastInsertRowid);
    recordAudit(db, { actor, action: 'billing.price_publish', targetType: 'price', targetId: id, detail: { planSlug: input.planSlug, interval: input.interval, amountCents: input.amountCents, previousCents: cur?.amountCents ?? null } });
    return toPrice(db.prepare('SELECT * FROM prices WHERE id = ?').get(id) as unknown as Row);
  });
}
