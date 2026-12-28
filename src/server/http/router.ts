import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError, badRequest } from './errors';

export interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string | string[]>;
  /** Resposta binária (ex.: imagem). Se presente, `body` é ignorado e o Content-Type vem de `headers`. */
  bytes?: Uint8Array;
}

export interface RequestContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  /** Lê e valida o corpo JSON (máx. 100 KB). Só use em POST/PUT/PATCH/DELETE. */
  readJson(): Promise<unknown>;
  /**
   * Lê o corpo binário até `maxBytes` (413 se exceder, sem ler o resto). Só aceita os tipos
   * `allowedTypes` (415 caso contrário): tipos não-simples exigem preflight CORS, o que mitiga CSRF.
   */
  readBytes(maxBytes: number, allowedTypes: readonly string[]): Promise<Uint8Array>;
  /** Preenchido pelo middleware de autenticação em rotas protegidas. */
  userId?: number;
}

export type Handler = (ctx: RequestContext) => Reply | Promise<Reply>;

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
}

const MAX_BODY_BYTES = 100 * 1024;

export class Router {
  private routes: Route[] = [];

  add(method: string, pattern: string, handler: Handler): this {
    this.routes.push({ method, segments: split(pattern), handler });
    return this;
  }
  get = (p: string, h: Handler) => this.add('GET', p, h);
  post = (p: string, h: Handler) => this.add('POST', p, h);
  put = (p: string, h: Handler) => this.add('PUT', p, h);
  delete = (p: string, h: Handler) => this.add('DELETE', p, h);

  /** Devolve o handler e os parâmetros da rota, ou `undefined` se nenhuma casar. */
  match(
    method: string,
    pathname: string,
  ): { handler: Handler; params: Record<string, string> } | 'method_not_allowed' | undefined {
    const parts = split(pathname);
    let pathMatched = false;
    for (const route of this.routes) {
      const params = matchSegments(route.segments, parts);
      if (!params) continue;
      pathMatched = true;
      if (route.method === method) return { handler: route.handler, params };
    }
    return pathMatched ? 'method_not_allowed' : undefined;
  }
}

function split(p: string): string[] {
  return p.split('/').filter(Boolean);
}

function matchSegments(pattern: string[], actual: string[]): Record<string, string> | null {
  if (pattern.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i] as string;
    const a = actual[i] as string;
    if (p.startsWith(':')) {
      try {
        params[p.slice(1)] = decodeURIComponent(a);
      } catch {
        return null;
      }
    } else if (p !== a) {
      return null;
    }
  }
  return params;
}

export function makeReadJson(req: IncomingMessage): () => Promise<unknown> {
  let cached: Promise<unknown> | undefined;
  return () => {
    cached ??= (async () => {
      const type = req.headers['content-type'] ?? '';
      // Exigir application/json também mitiga CSRF: formulários cross-site não conseguem enviá-lo.
      if (!type.toLowerCase().startsWith('application/json')) {
        throw new HttpError(415, 'unsupported_media_type', 'Use Content-Type: application/json.');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const buf = chunk as Buffer;
        size += buf.length;
        if (size > MAX_BODY_BYTES) throw new HttpError(413, 'payload_too_large', 'Corpo grande demais.');
        chunks.push(buf);
      }
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') return {};
      try {
        return JSON.parse(text);
      } catch {
        throw badRequest('invalid_json', 'JSON malformado.');
      }
    })();
    return cached;
  };
}

export function makeReadBytes(req: IncomingMessage): RequestContext['readBytes'] {
  return async (maxBytes, allowedTypes) => {
    const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!allowedTypes.includes(type)) throw new HttpError(415, 'unsupported_media_type', 'Tipo de conteúdo não aceito.');
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'payload_too_large', 'Arquivo grande demais.');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buf = chunk as Buffer;
      size += buf.length;
      if (size > maxBytes) throw new HttpError(413, 'payload_too_large', 'Arquivo grande demais.');
      chunks.push(buf);
    }
    return new Uint8Array(Buffer.concat(chunks));
  };
}
