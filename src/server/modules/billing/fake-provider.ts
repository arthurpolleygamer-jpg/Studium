import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { WebhookError, type BillingEvent, type PaymentProvider } from './provider';
import { verifySignature } from './signing';

const iso = z.string().datetime();
const eventSchema = z.discriminatedUnion('type', [
  z.object({ id: z.string().min(1).max(100), type: z.literal('checkout.completed'), checkoutRef: z.string().min(1).max(100), providerSubRef: z.string().min(1).max(100), periodEnd: iso }).strict(),
  z.object({ id: z.string().min(1).max(100), type: z.literal('invoice.paid'), providerSubRef: z.string().min(1).max(100), periodEnd: iso }).strict(),
  z.object({ id: z.string().min(1).max(100), type: z.literal('invoice.payment_failed'), providerSubRef: z.string().min(1).max(100) }).strict(),
  z.object({ id: z.string().min(1).max(100), type: z.literal('subscription.canceled'), providerSubRef: z.string().min(1).max(100) }).strict(),
]);

/** Provedor de TESTE: não cobra ninguém. O pagamento só "acontece" quando alguém com o segredo assina um evento. */
export class FakeProvider implements PaymentProvider {
  readonly name = 'fake'; readonly sandbox = true;
  canceled: string[] = [];
  constructor(private readonly secret: string) {}
  async createCheckout() { const ref = `fake_cs_${randomBytes(9).toString('hex')}`; return { checkoutRef: ref, url: `sandbox://checkout/${ref}` }; }
  async cancelSubscription(ref: string) { this.canceled.push(ref); }
  verifyWebhook(rawBody: Uint8Array, headers: Record<string, string | string[] | undefined>, now: Date): BillingEvent {
    const h = headers['studium-signature']; verifySignature(this.secret, rawBody, Array.isArray(h) ? h[0] : h, now);
    let json: unknown; try { json = JSON.parse(Buffer.from(rawBody).toString('utf8')); } catch { throw new WebhookError('bad_payload', 'Corpo não é JSON.'); }
    const r = eventSchema.safeParse(json); if (!r.success) throw new WebhookError('bad_payload', 'Evento inválido.');
    return r.data;
  }
}
