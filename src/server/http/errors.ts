import { ZodError, type ZodTypeAny, type z } from 'zod';

/** Erro previsto, devolvido ao cliente com status e código estável (o texto pode mudar). */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (code: string, message: string, details?: unknown) =>
  new HttpError(400, code, message, details);
export const unauthorized = (message = 'Faça login para continuar.') =>
  new HttpError(401, 'unauthorized', message);
export const forbidden = (message = 'Você não tem acesso a este recurso.') =>
  new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Recurso não encontrado.') =>
  new HttpError(404, 'not_found', message);
export const conflict = (code: string, message: string) => new HttpError(409, code, message);

/** Valida `input` com um schema zod; falhas viram HTTP 400 com a lista de campos inválidos. */
export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  try {
    return schema.parse(input);
  } catch (err) {
    if (err instanceof ZodError) {
      throw badRequest(
        'validation_error',
        'Dados inválidos.',
        err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      );
    }
    throw err;
  }
}
