import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PLANS, salesAllowed } from '../src/server/modules/billing/plans';
import type { PaymentProvider } from '../src/server/modules/billing/provider';
import { Client, startServer } from './helpers';

describe('trava de venda', () => {
  it('sandbox sempre pode; dinheiro real exige planos decididos E todos os recursos prometidos no ar', () => {
    const all = PLANS.plus.features;
    assert.equal(salesAllowed(true, true, []), true);
    assert.equal(salesAllowed(false, true, all), false, 'planos provisórios');
    assert.equal(salesAllowed(false, false, all.slice(1)), false, 'falta um recurso prometido');
    assert.equal(salesAllowed(false, false, []), false);
    assert.equal(salesAllowed(false, false, all), true);
  });

  it('com provedor REAL ligado por engano, o checkout é recusado antes de falar com o provedor', async () => {
    let calls = 0;
    const real: PaymentProvider = { name: 'real', sandbox: false, createCheckout: async () => { calls++; return { checkoutRef: 'x', url: 'https://pay.example/x' }; }, cancelSubscription: async () => {}, verifyWebhook: () => { throw new Error('não usado'); } };
    const s = await startServer({}, () => new Date('2026-12-20T15:00:00Z'), { payments: real });
    try {
      s.db.prepare("INSERT INTO prices (plan_slug, interval, amount_cents, currency, valid_from) VALUES ('plus', 'month', 1990, 'BRL', '2026-12-01T00:00:00.000Z')").run();
      const c = new Client(s.baseUrl); await c.post('/api/auth/register', { name: 'Ana', email: 'a@t.com', password: 'senha-forte-123' });
      const r = await c.post('/api/billing/checkout', { planSlug: 'plus', interval: 'month' });
      assert.equal(r.status, 409); assert.equal(r.body.error.code, 'sales_not_open'); assert.equal(calls, 0);
      assert.equal((s.db.prepare('SELECT COUNT(*) n FROM subscriptions').get() as { n: number }).n, 0);
      const p = (await c.get('/api/billing/plans')).body; assert.equal(p.paymentsEnabled, true); assert.equal(p.salesOpen, false); assert.equal(p.sandbox, false);
    } finally { await s.close(); }
  });

  it('sem provedor: vendas fechadas; provedor de teste: abertas', async () => {
    const off = await startServer(); const on = await startServer({ billingProvider: 'fake', billingWebhookSecret: 'segredo-de-teste-com-mais-de-16' });
    try {
      assert.equal((await new Client(off.baseUrl).get('/api/billing/plans')).body.salesOpen, false);
      assert.equal((await new Client(on.baseUrl).get('/api/billing/plans')).body.salesOpen, true);
    } finally { await off.close(); await on.close(); }
  });
});
