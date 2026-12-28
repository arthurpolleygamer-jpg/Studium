import type { ApiErrorBody } from '../../shared/api';

/** Uma gravação deu certo: o que foi lido antes pode estar velho. */
export const DATA_CHANGED = 'studium:dados-mudaram';
export const SESSION_LOST = 'studium:sessao-encerrada';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details: { field: string; message: string }[] = []) {
    super(message);
  }
}

/** Fetch JSON da API do STUDIUM (mesma origem, cookie de sessão). Erros viram ApiError em pt-BR. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method, credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Sem conexão com o servidor. Verifique sua internet e tente de novo.');
  }
  if (res.ok && method !== 'GET') window.dispatchEvent(new Event(DATA_CHANGED));
  if (res.status === 204) return undefined as T;
  let json: unknown = null;
  try { json = await res.json(); } catch { /* corpo vazio ou não-JSON */ }
  if (!res.ok) {
    // Sessão encerrada no meio do uso (expirou, senha trocada em outro aparelho…): o app decide o que fazer. Login e a consulta inicial respondem 401 normalmente.
    if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/me') window.dispatchEvent(new Event(SESSION_LOST));
    const e = (json as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Erro ${res.status}.`, e?.details ?? []);
  }
  return json as T;
}
export const get = <T,>(p: string) => api<T>('GET', p);
export const post = <T,>(p: string, b?: unknown) => api<T>('POST', p, b ?? {});
export const put = <T,>(p: string, b: unknown) => api<T>('PUT', p, b);

/** Texto de erro para o usuário: usa os detalhes por campo quando a API os envia ("Dados inválidos" sozinho não ajuda ninguém). */
export function errorText(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback;
  const msgs = e.details.map((d) => d.message).filter((m) => m);
  return msgs.length > 0 ? msgs.join(' ') : e.message;
}
