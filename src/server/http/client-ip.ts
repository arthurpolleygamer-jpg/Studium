import type { IncomingMessage } from 'node:http';

/**
 * IP de quem fez o pedido, usado nos limites de cadastro e login.
 * Atrás do proxy da hospedagem o socket mostra sempre o IP do proxy; o real vem num cabeçalho definido por ela.
 * Sem `header` configurado o cabeçalho é ignorado: qualquer pessoa pode inventá-lo e escapar dos limites.
 * Em lista ("a, b"), vale o ÚLTIMO: é o único que o nosso proxy acrescentou; os anteriores podem vir forjados.
 */
export function clientIp(req: IncomingMessage, header: string): string {
  const raw = header ? req.headers[header] : undefined;
  const value = (Array.isArray(raw) ? raw.join(',') : raw)?.split(',').at(-1)?.trim();
  return value || req.socket.remoteAddress || 'unknown';
}
