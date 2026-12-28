import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebhookError } from './provider';

export const TOLERANCE_SECONDS = 300;
/** Cabeçalho `Studium-Signature: t=<unix>,v1=<hex>`; HMAC-SHA256 de `${t}.${corpo cru}` com o segredo do webhook. */
export function sign(secret: string, rawBody: Uint8Array | string, unixSeconds: number): string {
  const mac = createHmac('sha256', secret).update(`${unixSeconds}.`).update(rawBody).digest('hex');
  return `t=${unixSeconds},v1=${mac}`;
}
export function verifySignature(secret: string, rawBody: Uint8Array, header: string | undefined, now: Date): void {
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!m) throw new WebhookError('bad_signature', 'Assinatura ausente ou malformada.');
  const t = Number(m[1]);
  const expected = Buffer.from(sign(secret, rawBody, t).split('v1=')[1]!, 'hex'); const got = Buffer.from(m[2]!, 'hex');
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) throw new WebhookError('bad_signature', 'Assinatura inválida.');
  // Só depois de validar a assinatura é que o carimbo de tempo é confiável.
  if (Math.abs(now.getTime() / 1000 - t) > TOLERANCE_SECONDS) throw new WebhookError('stale_timestamp', 'Evento fora da janela de tempo (possível reenvio malicioso).');
}
