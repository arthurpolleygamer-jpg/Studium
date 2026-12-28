/**
 * Formato da resposta de cada tipo de atividade. As colunas comuns (quem, quando, certo/errado) são iguais para todos;
 * só a RESPOSTA muda, e cada formato tem o próprio esquema. Um formato novo = uma linha em `answer_formats` + um esquema aqui.
 * Todos têm tela, menos o flashcard.
 */
import { z } from 'zod';

const text = (max: number) => z.string().max(max);
const index = z.number().int().min(0).max(99);

export const RESPONSE = {
  /** Posição da alternativa escolhida. */
  multiple_choice: z.object({ position: z.number().int().min(0).max(9) }).strict(),
  /** Posições marcadas, sem repetir. */
  multiple_select: z.object({ positions: z.array(z.number().int().min(0).max(9)).min(1).max(10) }).strict().refine((v) => new Set(v.positions).size === v.positions.length, 'Alternativa repetida.'),
  short_text: z.object({ text: text(300).min(1) }).strict(),
  true_false: z.object({ value: z.boolean() }).strict(),
  /** `raw` guarda o que a pessoa digitou ("3,50"); `value` é o número entendido, ou nulo se não era um número. */
  numeric: z.object({ raw: text(60).min(1), value: z.number().finite().nullable() }).strict(),
  /** Uma entrada por lacuna, na ordem do texto. Vazia = lacuna deixada em branco. */
  fill_blanks: z.object({ blanks: z.array(text(200)).min(1).max(30) }).strict(),
  /** Pares [item da esquerda, item da direita]. */
  matching: z.object({ pairs: z.array(z.tuple([index, index])).min(1).max(30) }).strict()
    .refine((v) => new Set(v.pairs.map((p) => p[0])).size === v.pairs.length, 'Item associado duas vezes.'),
  /** Itens na ordem em que a pessoa os deixou. */
  ordering: z.object({ order: z.array(index).min(2).max(30) }).strict().refine((v) => new Set(v.order).size === v.order.length, 'Item repetido na ordem.'),
  open_text: z.object({ text: text(10_000).min(1) }).strict(),
  /** Autoavaliação do cartão. */
  flashcard: z.object({ recall: z.enum(['errei', 'dificil', 'bom', 'facil']) }).strict(),
} as const;

export type AnswerFormat = keyof typeof RESPONSE;
export type ResponseOf<F extends AnswerFormat> = z.infer<(typeof RESPONSE)[F]>;
export const FORMATS = Object.keys(RESPONSE) as AnswerFormat[];

export class InvalidResponse extends Error {}
/** Valida e serializa. Lança em vez de gravar algo que depois ninguém saberia ler. */
export function encodeResponse<F extends AnswerFormat>(format: F, value: ResponseOf<F>): string {
  const r = RESPONSE[format].safeParse(value); if (!r.success) throw new InvalidResponse(`Resposta inválida para ${format}: ${r.error.issues[0]?.message ?? ''}`); return JSON.stringify(r.data);
}
export function decodeResponse<F extends AnswerFormat>(format: F, json: string): ResponseOf<F> { return RESPONSE[format].parse(JSON.parse(json)) as ResponseOf<F>; }
