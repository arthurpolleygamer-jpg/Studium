/** Correção no servidor, por regra fixa, sem IA. Um lugar só para lição, revisão e simulado. */
import { publicView, type Interaction, type InteractionResponse } from '../../../shared/interactions';
import { HttpError, badRequest } from '../../http/errors';
import type { QuestionData } from '../cms/data';
import { RESPONSE, type AnswerFormat } from './formats';
import type { Grade } from './registry';

export interface AnswerBody { position?: number | null | undefined; response?: unknown }
export interface ReadAnswer { format: AnswerFormat; response: any }

/** "3,50", "1.234,5", "3/4", "-2" → números possíveis. "1.234" é ambíguo (mil ou um vírgula…): as duas leituras valem. */
export function readNumbers(raw: string): number[] {
  const t = raw.trim().replace(/\s+/g, '').replace(/−/g, '-').replace(/^R\$/i, '').replace(/%$/, '');
  const f = /^(-?[\d.,]+)\/([\d.,]+)$/.exec(t); if (f) return readNumbers(f[1]!).flatMap((a) => readNumbers(f[2]!).filter((b) => b !== 0).map((b) => a / b));
  if (/^-?\d{1,3}(\.\d{3})+,\d+$|^-?\d+,\d+$/.test(t)) return [Number(t.replace(/\./g, '').replace(',', '.'))];
  const out = /^-?(\d+(\.\d+)?|\.\d+)$/.test(t) ? [Number(t)] : []; if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) out.push(Number(t.replace(/\./g, ''))); return out.filter(Number.isFinite);
}
/** Compara textos sem ligar para espaços, maiúsculas e acentos (salvo quando a questão exige a grafia exata). */
export const normalText = (s: string, exact: boolean): string => { const t = s.normalize('NFC').trim().replace(/\s+/g, ' ').replace(/[.!?;,]+$/, ''); return exact ? t : t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR'); };

export function gradeInteraction(i: Interaction, r: InteractionResponse): Grade | null {
  const part = (ok: number, total: number): Grade => ({ correct: ok === total, score: Math.round((ok / total) * 1000) / 1000 }); const has = (list: string[], x: string, exact = false) => list.some((a) => normalText(a, exact) === normalText(x, exact));
  switch (i.format) {
    case 'open_text': return null; // ninguém corrige sozinho: a pessoa compara com o modelo
    case 'true_false': return part((r as { value: boolean }).value === i.value ? 1 : 0, 1);
    case 'numeric': return part(readNumbers((r as { raw: string }).raw).some((n) => Math.abs(n - i.value) <= i.tolerance + Math.abs(i.value) * 1e-9 + 1e-12) ? 1 : 0, 1);
    case 'short_text': return part(has(i.accepted, (r as { text: string }).text, i.caseSensitive) ? 1 : 0, 1);
    case 'fill_blanks': { const b = (r as { blanks: string[] }).blanks; return part(i.blanks.filter((acc, n) => { const x = b[n] ?? ''; return has(acc, x) || acc.some((a) => { const want = readNumbers(a); return want.length > 0 && readNumbers(x).some((v) => want.includes(v)); }); }).length, i.blanks.length); }
    case 'multiple_select': { const p = new Set((r as { positions: number[] }).positions); return part(i.options.filter((_, n) => p.has(n) === i.correct.includes(n)).length, i.options.length); }
    case 'matching': { const p = new Map((r as { pairs: [number, number][] }).pairs); return part(i.left.filter((_, n) => { const got = p.get(n); return got !== undefined && (got === i.pairs[n] || i.right[got] === i.right[i.pairs[n]!]); }).length, i.left.length); }
    case 'ordering': { const o = (r as { order: number[] }).order; return part(i.order.filter((x, n) => i.items[o[n] ?? -1] === i.items[x]).length, i.order.length); }
  }
}
/** Lê e confere a resposta enviada contra a questão que a pessoa viu. Recusa o que não combina com o tipo, em vez de marcar errado. */
export function readAnswer(q: QuestionData, body: AnswerBody): ReadAnswer {
  if (!q.interaction) { if (body.response !== undefined || typeof body.position !== 'number' || q.options[body.position] === undefined) throw badRequest('invalid_option', 'Alternativa inválida.'); return { format: 'multiple_choice', response: { position: body.position } }; }
  const i = q.interaction; const v = publicView(i); const p = RESPONSE[i.format].safeParse(i.format === 'numeric' && body.response && typeof body.response === 'object' ? { ...body.response, value: readNumbers(String((body.response as { raw?: unknown }).raw ?? ''))[0] ?? null } : body.response);
  if (!p.success) throw new HttpError(400, 'invalid_response', 'Resposta incompleta ou em formato inválido.'); const r = p.data as any; const bad = () => { throw new HttpError(400, 'invalid_response', 'A resposta não combina com esta questão.'); };
  if (v.format === 'multiple_select' && r.positions.some((x: number) => v.options[x] === undefined)) bad(); if (v.format === 'fill_blanks' && r.blanks.length !== v.count) bad();
  if (v.format === 'matching' && (r.pairs.length !== v.left.length || r.pairs.some(([a, b]: [number, number]) => v.left[a] === undefined || v.right[b] === undefined))) bad(); if (v.format === 'ordering' && (r.order.length !== v.items.length || r.order.some((x: number) => v.items[x] === undefined))) bad();
  return { format: i.format, response: r };
}
export const gradeQuestion = (q: QuestionData, a: ReadAnswer): Grade | null => (q.interaction ? gradeInteraction(q.interaction, a.response as InteractionResponse) : { correct: (a.response as { position: number }).position === q.correct });
