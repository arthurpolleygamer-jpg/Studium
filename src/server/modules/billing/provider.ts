/**
 * Contrato com o provedor de pagamento. O STUDIUM nunca vê nem guarda dado de cartão: o pagamento acontece
 * na página do provedor e só voltam referências opacas + eventos assinados (webhook).
 * Trocar de provedor = nova implementação desta interface; o restante do sistema não muda.
 */
export interface CheckoutRequest { subscriptionId: number; userId: number; planSlug: 'plus'; interval: 'month' | 'year'; amountCents: number; currency: 'BRL' }
export interface CheckoutSession { checkoutRef: string; url: string }

export type BillingEvent =
  | { id: string; type: 'checkout.completed'; checkoutRef: string; providerSubRef: string; periodEnd: string }
  | { id: string; type: 'invoice.paid'; providerSubRef: string; periodEnd: string }
  | { id: string; type: 'invoice.payment_failed'; providerSubRef: string }
  | { id: string; type: 'subscription.canceled'; providerSubRef: string };

export interface PaymentProvider {
  readonly name: string;
  /** true só para provedores de teste: a API avisa o cliente que nada é cobrado de verdade. */
  readonly sandbox: boolean;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  cancelSubscription(providerSubRef: string): Promise<void>;
  /** Verifica a assinatura sobre o corpo CRU e devolve o evento tipado, ou lança `WebhookError`. */
  verifyWebhook(rawBody: Uint8Array, headers: Record<string, string | string[] | undefined>, now: Date): BillingEvent;
}

export class WebhookError extends Error {
  constructor(readonly code: 'bad_signature' | 'stale_timestamp' | 'bad_payload', message: string) { super(message); }
}
