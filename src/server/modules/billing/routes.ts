import { z } from 'zod';
import type { AppDeps } from '../../app';
import { HttpError, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requireAuth, requirePermission } from '../auth/middleware';
import { currentPrices, priceHistory, publishPrice } from './catalog';
import { entitlementsOf } from './entitlements';
import { AVAILABLE_FEATURES, PLANS, PLANS_ARE_PROVISIONAL, salesAllowed } from './plans';
import type { PaymentProvider } from './provider';
import { cancelSubscription, handleWebhook, startCheckout } from './service';

const checkoutBody = z.object({ planSlug: z.literal('plus'), interval: z.enum(['month', 'year']) }).strict();
const priceBody = z.object({ planSlug: z.literal('plus'), interval: z.enum(['month', 'year']), amountCents: z.number().int() }).strict();

export function registerBillingRoutes(router: Router, deps: AppDeps, provider: PaymentProvider | null): void {
  const { db } = deps;
  const need = (): PaymentProvider => { if (!provider) throw new HttpError(503, 'billing_not_configured', 'Pagamentos ainda não estão configurados.'); return provider; };

  router.get('/api/billing/plans', () => ({
    body: {
      sandbox: provider?.sandbox ?? null, paymentsEnabled: provider !== null, provisional: PLANS_ARE_PROVISIONAL,
      salesOpen: provider !== null && salesAllowed(provider.sandbox), availableFeatures: AVAILABLE_FEATURES,
      plans: [
        { slug: 'free', name: PLANS.free.name, features: PLANS.free.features, aiRequestsPerDay: PLANS.free.aiRequestsPerDay, prices: [] },
        { slug: 'plus', name: PLANS.plus.name, features: PLANS.plus.features, aiRequestsPerDay: PLANS.plus.aiRequestsPerDay,
          prices: currentPrices(db).filter((p) => p.planSlug === 'plus').map((p) => ({ interval: p.interval, amountCents: p.amountCents, currency: p.currency })) },
      ],
    },
  }));
  router.get('/api/me/entitlements', requireAuth(deps, (ctx) => ({ body: entitlementsOf(db, ctx.user, deps.clock()) })));
  router.post('/api/billing/checkout', requireAuth(deps, async (ctx) => ({
    body: await startCheckout(db, need(), ctx.user, parse(checkoutBody, await ctx.readJson()), deps.clock()),
  })));
  router.post('/api/billing/cancel', requireAuth(deps, async (ctx) => { await cancelSubscription(db, need(), ctx.user, deps.clock()); return { status: 204 }; }));

  // Chamado pelo provedor (sem cookie): a autenticação é a ASSINATURA sobre o corpo cru.
  router.post('/api/billing/webhook/:provider', async (ctx) => {
    const p = need();
    if (ctx.params.provider !== p.name) throw new HttpError(404, 'not_found', 'Recurso não encontrado.');
    const raw = await ctx.readBytes(64 * 1024, ['application/json']);
    return { body: handleWebhook(db, p, raw, ctx.req.headers, deps.clock()) };
  });

  router.get('/api/admin/billing/prices', requirePermission(deps, 'billing:manage', () => ({ body: { current: currentPrices(db), history: priceHistory(db) } })));
  router.post('/api/admin/billing/prices', requirePermission(deps, 'billing:manage', async (ctx) => ({
    status: 201, body: { price: publishPrice(db, ctx.user, parse(priceBody, await ctx.readJson()), deps.clock()) },
  })));
}
