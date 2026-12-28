import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { aiQuota, can, consumeAiRequest, planOf } from '../src/server/modules/billing/entitlements';
import { sign } from '../src/server/modules/billing/signing';
import { Client, startServer, type TestServer } from './helpers';

const SECRET = 'segredo-de-teste-com-mais-de-16';
let now: Date; let s: TestServer;
const one = (sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const all = (sql: string, ...a: any[]) => (s.db.prepare(sql).all(...a) as any[]).map((r) => ({ ...r }));
const iso = (d: string) => `${d}T00:00:00.000Z`;

async function boot(fake = true) {
  now = new Date('2026-12-20T15:00:00Z');
  s = await startServer(fake ? { billingProvider: 'fake', billingWebhookSecret: SECRET } : {}, () => now);
}
async function person(role: Role, email: string, tz = 'America/Boa_Vista'): Promise<{ c: Client; id: number }> {
  const c = new Client(s.baseUrl);
  assert.equal((await c.post('/api/auth/register', { name: email, email, password: 'senha-forte-1', timezone: tz })).status, 201);
  if (role !== 'student') s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email);
  return { c, id: one('SELECT id FROM users WHERE email = ?', email).id };
}
/** envia um evento assinado como o provedor faria */
async function hook(ev: object, opts: { secret?: string; t?: number; raw?: string; type?: string; provider?: string; omitSig?: boolean } = {}) {
  const body = opts.raw ?? JSON.stringify(ev);
  const headers: Record<string, string> = { 'Content-Type': opts.type ?? 'application/json' };
  if (!opts.omitSig) headers['Studium-Signature'] = sign(opts.secret ?? SECRET, body, opts.t ?? Math.floor(now.getTime() / 1000));
  return new Client(s.baseUrl).raw('POST', `/api/billing/webhook/${opts.provider ?? 'fake'}`, { body: new TextEncoder().encode(body), headers });
}
let evSeq = 0; const eid = () => `evt_${++evSeq}`;

describe('catálogo de preços versionado', () => {
  beforeEach(() => boot()); afterEach(() => s.close());
  it('só quem tem billing:manage; valores inválidos recusados', async () => {
    const admin = await person('admin', 'a@t.com'); const editor = await person('editor', 'e@t.com'); const st = await person('student', 's@t.com');
    const body = { planSlug: 'plus', interval: 'month', amountCents: 1990 };
    assert.equal((await new Client(s.baseUrl).post('/api/admin/billing/prices', body)).status, 401);
    for (const u of [editor, st]) assert.equal((await u.c.post('/api/admin/billing/prices', body)).status, 403);
    assert.equal((await editor.c.get('/api/admin/billing/prices')).status, 403);
    for (const bad of [{ ...body, amountCents: 0 }, { ...body, amountCents: -5 }, { ...body, amountCents: 19.9 }, { ...body, amountCents: 100_000_001 }, { ...body, planSlug: 'free' }, { ...body, interval: 'week' }, { ...body, extra: 1 }]) {
      assert.equal((await admin.c.post('/api/admin/billing/prices', bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await admin.c.post('/api/admin/billing/prices', body)).status, 201);
  });
  it('mudar o preço encerra o anterior (histórico preservado), repetir o mesmo é 409, tudo auditado', async () => {
    const admin = await person('admin', 'a@t.com');
    const post = (cents: number) => admin.c.post('/api/admin/billing/prices', { planSlug: 'plus', interval: 'month', amountCents: cents });
    assert.equal((await post(1990)).status, 201);
    now = new Date('2026-12-21T10:00:00Z');
    assert.equal((await post(1990)).status, 409);
    assert.equal((await post(2490)).status, 201);
    const rows = all("SELECT amount_cents a, valid_from f, valid_until u FROM prices ORDER BY id");
    assert.deepEqual(rows.map((r) => r.a), [1990, 2490]);
    assert.equal(rows[0].u, rows[1].f, 'a versão antiga termina exatamente quando a nova começa');
    assert.equal(rows[1].u, null);
    const list = (await admin.c.get('/api/admin/billing/prices')).body;
    assert.deepEqual(list.current.map((p: any) => p.amountCents), [2490]); assert.equal(list.history.length, 2);
    const audit = all("SELECT detail FROM audit_log WHERE action = 'billing.price_publish' ORDER BY id").map((r) => JSON.parse(r.detail));
    assert.deepEqual(audit.map((d) => [d.amountCents, d.previousCents]), [[1990, null], [2490, 1990]]);
    assert.throws(() => s.db.prepare("INSERT INTO prices (plan_slug, interval, amount_cents, valid_from) VALUES ('plus','month',3000,'x')").run(), 'duas versões vigentes são impossíveis no banco');
  });
  it('duas publicações no mesmo instante ou com relógio que voltou geram linha do tempo válida', async () => {
    const admin = await person('admin', 'a@t.com');
    const post = (c: number) => admin.c.post('/api/admin/billing/prices', { planSlug: 'plus', interval: 'month', amountCents: c });
    assert.equal((await post(1000)).status, 201); assert.equal((await post(1100)).status, 201);
    now = new Date('2020-01-01T00:00:00Z'); assert.equal((await post(1200)).status, 201);
    const rows = all('SELECT valid_from f, valid_until u FROM prices ORDER BY id');
    assert.ok(rows[0].u > rows[0].f && rows[1].u > rows[1].f); assert.equal(rows[0].u, rows[1].f); assert.equal(rows[1].u, rows[2].f);
  });
  it('/api/billing/plans é público, sinaliza sandbox e provisório, e mostra só o preço vigente', async () => {
    const admin = await person('admin', 'a@t.com');
    await admin.c.post('/api/admin/billing/prices', { planSlug: 'plus', interval: 'month', amountCents: 1990 });
    await admin.c.post('/api/admin/billing/prices', { planSlug: 'plus', interval: 'month', amountCents: 2490 });
    const r = await new Client(s.baseUrl).get('/api/billing/plans');
    assert.equal(r.status, 200); assert.equal(r.body.sandbox, true); assert.equal(r.body.provisional, true); assert.equal(r.body.paymentsEnabled, true);
    assert.deepEqual(r.body.plans.find((p: any) => p.slug === 'plus').prices, [{ interval: 'month', amountCents: 2490, currency: 'BRL' }]);
    assert.deepEqual(r.body.plans.find((p: any) => p.slug === 'free').prices, []);
  });
});

describe('direitos de acesso e cotas', () => {
  beforeEach(() => boot()); afterEach(() => s.close());
  const makePlus = (uid: number, end: string, status = 'active') => {
    s.db.prepare("INSERT OR IGNORE INTO prices (plan_slug, interval, amount_cents, valid_from) VALUES ('plus','month',1990,'2026-01-01T00:00:00.000Z')").run();
    s.db.prepare(`INSERT INTO subscriptions (user_id, plan_slug, price_id, status, provider, checkout_ref, provider_sub_ref, current_period_end, created_at, updated_at)
                  VALUES (?, 'plus', ?, ?, 'fake', ?, ?, ?, '2026-12-01', '2026-12-01')`).run(uid, one("SELECT id i FROM prices WHERE valid_until IS NULL").i, status, `cs${uid}${status}`, `sub${uid}${status}`, end);
  };
  it('gratuito por padrão; Plus só com assinatura de período vigente (active/past_due/canceled), nunca pending/expired', async () => {
    const p = await person('student', 'p@t.com'); const u = { id: p.id };
    assert.equal(planOf(s.db, p.id, now), 'free'); assert.equal(can(s.db, u, 'exams', now), false); assert.equal(can(s.db, u, 'ai_tutor', now), true);
    for (const [status, expected] of [['pending', 'free'], ['expired', 'free'], ['active', 'plus'], ['past_due', 'plus'], ['canceled', 'plus']] as const) {
      s.db.prepare('DELETE FROM subscriptions').run(); makePlus(p.id, '2027-01-10T00:00:00.000Z', status);
      assert.equal(planOf(s.db, p.id, now), expected, status);
      if (status === 'active') assert.equal(can(s.db, u, 'exams', now), true);
    }
    s.db.prepare('DELETE FROM subscriptions').run(); makePlus(p.id, '2026-12-20T15:00:00.000Z');
    assert.equal(planOf(s.db, p.id, now), 'free', 'período que termina exatamente agora já venceu');
    s.db.prepare('DELETE FROM subscriptions').run(); makePlus(p.id, '2026-12-20T15:00:00.001Z');
    assert.equal(planOf(s.db, p.id, now), 'plus');
  });
  it('cota diária de IA: limite do plano, atômica, reinicia na virada do dia LOCAL do aluno', async () => {
    const p = await person('student', 'p@t.com', 'America/Boa_Vista'); const u = { id: p.id, timezone: 'America/Boa_Vista' };
    assert.deepEqual(aiQuota(s.db, u, now), { limit: 3, used: 0, remaining: 3, resetsAt: '2026-12-21T04:00:00.000Z' });
    for (let i = 1; i <= 3; i++) assert.equal(consumeAiRequest(s.db, u, now).allowed, true, `uso ${i}`);
    const denied = consumeAiRequest(s.db, u, now);
    assert.equal(denied.allowed, false); assert.equal(denied.quota.used, 3, 'negado não incrementa');
    assert.equal(one("SELECT used FROM quota_usage WHERE user_id = ?", p.id).used, 3);
    now = new Date('2026-12-21T03:59:00Z'); assert.equal(consumeAiRequest(s.db, u, now).allowed, false, 'ainda é dia 20 em Boa Vista');
    now = new Date('2026-12-21T04:00:00Z'); assert.equal(consumeAiRequest(s.db, u, now).allowed, true, 'virou o dia local');
    now = new Date('2026-12-21T05:00:00Z');
    makePlus(p.id, '2027-02-01T00:00:00.000Z');
    assert.equal(aiQuota(s.db, u, now).limit, 50, 'Plus tem limite maior');
  });
  it('cota por pessoa: o uso de uma não afeta a outra', async () => {
    const a = await person('student', 'a@t.com'); const b = await person('student', 'b@t.com');
    for (let i = 0; i < 3; i++) consumeAiRequest(s.db, { id: a.id, timezone: 'America/Boa_Vista' }, now);
    assert.equal(consumeAiRequest(s.db, { id: b.id, timezone: 'America/Boa_Vista' }, now).allowed, true);
  });
  it('GET /api/me/entitlements exige login e reflete o plano', async () => {
    assert.equal((await new Client(s.baseUrl).get('/api/me/entitlements')).status, 401);
    const p = await person('student', 'p@t.com');
    const r = (await p.c.get('/api/me/entitlements')).body;
    assert.deepEqual([r.plan, r.features, r.aiQuota.limit, r.subscription], ['free', ['ai_tutor'], 3, null]);
  });
});

describe('checkout e webhooks (provedor de teste)', () => {
  beforeEach(async () => { await boot(); evSeq = 0; }); afterEach(() => s.close());
  async function setup() {
    const admin = await person('admin', 'a@t.com');
    await admin.c.post('/api/admin/billing/prices', { planSlug: 'plus', interval: 'month', amountCents: 1990 });
    const st = await person('student', 's@t.com');
    return { admin, st };
  }
  const buy = (c: Client, interval = 'month') => c.post('/api/billing/checkout', { planSlug: 'plus', interval });
  const ref = (uid: number) => one('SELECT checkout_ref r FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1', uid).r;
  const activate = async (uid: number, end = '2027-01-20T15:00:00.000Z', sub = 'sub_1') => hook({ id: eid(), type: 'checkout.completed', checkoutRef: ref(uid), providerSubRef: sub, periodEnd: end });

  it('sem provedor configurado: checkout e webhook respondem 503 e nada é ativado', async () => {
    await s.close(); await boot(false);
    const st = await person('student', 's@t.com');
    assert.equal((await buy(st.c)).status, 503);
    assert.equal((await hook({ id: 'x', type: 'invoice.paid', providerSubRef: 's', periodEnd: iso('2027-01-01') })).status, 503);
    assert.equal((await new Client(s.baseUrl).get('/api/billing/plans')).body.paymentsEnabled, false);
  });
  it('segredo curto (<16) mantém o provedor desligado', async () => {
    await s.close(); now = new Date('2026-12-20T15:00:00Z');
    s = await startServer({ billingProvider: 'fake', billingWebhookSecret: 'curto' }, () => now);
    const st = await person('student', 's@t.com'); assert.equal((await buy(st.c)).status, 503);
  });
  it('checkout exige login, plano válido e preço cadastrado', async () => {
    assert.equal((await buy(new Client(s.baseUrl))).status, 401);
    const st = await person('student', 's@t.com');
    assert.equal((await buy(st.c)).status, 409, 'sem preço cadastrado');
    assert.equal((await st.c.post('/api/billing/checkout', { planSlug: 'free', interval: 'month' })).status, 400);
    assert.equal((await st.c.post('/api/billing/checkout', { planSlug: 'plus', interval: 'month', amountCents: 1 })).status, 400, 'o cliente nunca define o preço');
  });
  it('fluxo: checkout cria pendente (sem acesso) → webhook assinado ativa → Plus com cota maior; preço fica travado', async () => {
    const { admin, st } = await setup();
    const r = await buy(st.c); assert.equal(r.status, 200);
    assert.deepEqual([r.body.sandbox, r.body.price.amountCents, r.body.checkoutUrl.startsWith('sandbox://')], [true, 1990, true]);
    assert.equal(one('SELECT status FROM subscriptions').status, 'pending');
    assert.equal((await st.c.get('/api/me/entitlements')).body.plan, 'free', 'pagar não é "clicar": sem confirmação do provedor não há acesso');
    await admin.c.post('/api/admin/billing/prices', { planSlug: 'plus', interval: 'month', amountCents: 2990 }); // preço sobe depois
    const w = await activate(st.id); assert.equal(w.status, 200); assert.deepEqual([w.json.duplicate, w.json.outcome], [false, 'activated']);
    const e = (await st.c.get('/api/me/entitlements')).body;
    assert.deepEqual([e.plan, e.features.includes('exams'), e.aiQuota.limit, e.subscription.status, e.subscription.currentPeriodEnd], ['plus', true, 50, 'active', '2027-01-20T15:00:00.000Z']);
    assert.equal(one('SELECT p.amount_cents a FROM subscriptions s JOIN prices p ON p.id = s.price_id').a, 1990, 'quem assinou a 19,90 continua ligado a esse preço');
  });
  it('webhook: assinatura ausente/errada/adulterada/vencida, JSON ruim, tipo errado, provedor errado, evento desconhecido', async () => {
    const { st } = await setup(); await buy(st.c);
    const ev = { id: eid(), type: 'checkout.completed', checkoutRef: ref(st.id), providerSubRef: 'sub_1', periodEnd: '2027-01-20T15:00:00.000Z' };
    const t = Math.floor(now.getTime() / 1000);
    assert.equal((await hook(ev, { omitSig: true })).status, 401);
    assert.equal((await hook(ev, { secret: 'outro-segredo-qualquer-123' })).status, 401);
    const good = JSON.stringify(ev); const raw = new TextEncoder().encode(good);
    const tampered = await new Client(s.baseUrl).raw('POST', '/api/billing/webhook/fake', { body: new TextEncoder().encode(good.replace('sub_1', 'sub_2')), headers: { 'Content-Type': 'application/json', 'Studium-Signature': sign(SECRET, good, t) } });
    assert.equal(tampered.status, 401, 'corpo alterado depois de assinado');
    assert.equal((await hook(ev, { t: t - 301 })).status, 401, 'velho demais'); assert.equal((await hook(ev, { t: t + 301 })).status, 401, 'futuro demais');
    assert.equal((await hook(ev, { t: t - 299 })).status, 200, 'dentro da janela');
    assert.equal((await hook({ ...ev, id: eid() }, { raw: 'não é json' })).status, 400);
    assert.equal((await hook({ id: eid(), type: 'refund.created' })).status, 400, 'tipo desconhecido');
    assert.equal((await hook({ ...ev, id: eid(), extra: 1 })).status, 400, 'campos extras recusados');
    assert.equal((await hook(ev, { type: 'text/plain' })).status, 415);
    assert.equal((await hook(ev, { provider: 'stripe' })).status, 404);
    assert.equal(raw.length > 0, true);
    assert.equal(all('SELECT * FROM billing_events').length, 1, 'só o evento válido foi registrado');
  });
  it('idempotência: reenvio do mesmo evento não repete efeito; período nunca encurta', async () => {
    const { st } = await setup(); await buy(st.c);
    const ev = { id: 'evt_fixo', type: 'checkout.completed', checkoutRef: ref(st.id), providerSubRef: 'sub_1', periodEnd: '2027-01-20T15:00:00.000Z' };
    assert.equal((await hook(ev)).json.duplicate, false);
    const again = await hook(ev); assert.deepEqual([again.status, again.json.duplicate], [200, true]);
    assert.equal(all('SELECT * FROM billing_events').length, 1);
    await hook({ id: 'p2', type: 'invoice.paid', providerSubRef: 'sub_1', periodEnd: '2027-02-20T15:00:00.000Z' });
    await hook({ id: 'p1-velho', type: 'invoice.paid', providerSubRef: 'sub_1', periodEnd: '2027-01-25T15:00:00.000Z' }); // chegou fora de ordem
    assert.equal(one('SELECT current_period_end e FROM subscriptions').e, '2027-02-20T15:00:00.000Z');
  });
  it('ciclo de vida: falha de pagamento mantém acesso até o fim do período; cancelado também; depois volta ao gratuito', async () => {
    const { st } = await setup(); await buy(st.c); await activate(st.id, '2027-01-20T15:00:00.000Z');
    await hook({ id: eid(), type: 'invoice.payment_failed', providerSubRef: 'sub_1' });
    assert.equal(one('SELECT status s FROM subscriptions').s, 'past_due'); assert.equal((await st.c.get('/api/me/entitlements')).body.plan, 'plus');
    await hook({ id: eid(), type: 'invoice.paid', providerSubRef: 'sub_1', periodEnd: '2027-02-20T15:00:00.000Z' });
    assert.equal(one('SELECT status s FROM subscriptions').s, 'active', 'pagou depois: volta a ativa');
    await hook({ id: eid(), type: 'subscription.canceled', providerSubRef: 'sub_1' });
    assert.equal(one('SELECT status s FROM subscriptions').s, 'canceled'); assert.equal((await st.c.get('/api/me/entitlements')).body.plan, 'plus', 'pagou até 20/02');
    const late = await hook({ id: eid(), type: 'invoice.paid', providerSubRef: 'sub_1', periodEnd: '2027-03-20T15:00:00.000Z' });
    assert.equal(late.json.outcome, 'ignored_inactive', 'cancelada não ressuscita por evento atrasado');
    now = new Date('2027-02-20T15:00:01Z'); assert.equal((await st.c.get('/api/me/entitlements')).body.plan, 'free');
  });
  it('já assinante não compra de novo; pendente abandonada é substituída; vencida libera nova compra', async () => {
    const { st } = await setup();
    await buy(st.c); const first = ref(st.id);
    await buy(st.c); assert.notEqual(ref(st.id), first);
    assert.deepEqual(all('SELECT status FROM subscriptions ORDER BY id').map((r) => r.status), ['expired', 'pending']);
    await activate(st.id, '2027-01-20T15:00:00.000Z');
    assert.equal((await buy(st.c)).status, 409);
    now = new Date('2027-01-21T00:00:00Z');
    assert.equal((await buy(st.c)).status, 200, 'período vencido sem renovação: pode assinar de novo');
    assert.deepEqual(all('SELECT status FROM subscriptions ORDER BY id').map((r) => r.status), ['expired', 'expired', 'pending']);
  });
  it('pagamento de checkout expirado com outro em aberto vai para revisão manual (nada some em silêncio)', async () => {
    const { st } = await setup();
    await buy(st.c); const old = ref(st.id); await buy(st.c);
    const r = await hook({ id: eid(), type: 'checkout.completed', checkoutRef: old, providerSubRef: 'sub_x', periodEnd: '2027-01-20T15:00:00.000Z' });
    assert.equal(r.json.outcome, 'needs_manual_review');
    assert.equal((await st.c.get('/api/me/entitlements')).body.plan, 'free');
    assert.equal(one("SELECT outcome o FROM billing_events WHERE event_id = ?", all('SELECT event_id e FROM billing_events')[0].e).o, 'needs_manual_review');
  });
  it('referências desconhecidas: 200 e registradas como ignoradas (provedor não reenvia para sempre)', async () => {
    await setup();
    const a = await hook({ id: eid(), type: 'invoice.paid', providerSubRef: 'nao_existe', periodEnd: iso('2027-01-01') });
    const b = await hook({ id: eid(), type: 'checkout.completed', checkoutRef: 'nao_existe', providerSubRef: 'x', periodEnd: iso('2027-01-01') });
    assert.deepEqual([a.status, a.json.outcome, b.status, b.json.outcome], [200, 'ignored_unknown_subscription', 200, 'ignored_unknown_checkout']);
  });
  it('cancelar: agenda o fim no período, é idempotente e exige assinatura ativa', async () => {
    const { st } = await setup();
    assert.equal((await st.c.post('/api/billing/cancel')).status, 404);
    await buy(st.c); await activate(st.id);
    assert.equal((await st.c.post('/api/billing/cancel')).status, 204); assert.equal((await st.c.post('/api/billing/cancel')).status, 204);
    assert.equal(one('SELECT cancel_at_period_end c, status s FROM subscriptions').c, 1);
    assert.equal(one('SELECT status s FROM subscriptions').s, 'active', 'segue ativa até o fim do período');
    assert.equal((await new Client(s.baseUrl).post('/api/billing/cancel')).status, 401);
  });
  it('nenhum dado de cartão existe no esquema de cobrança', () => {
    for (const t of ['prices', 'subscriptions', 'billing_events', 'quota_usage']) {
      for (const c of all(`PRAGMA table_info(${t})`)) assert.ok(!/card|cartao|cartão|pan|cvv|cvc|expir|holder|number/i.test(c.name), `${t}.${c.name}`);
    }
  });
});
