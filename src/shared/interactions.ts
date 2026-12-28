/**
 * Tipos de questão além da múltipla escolha. Um formato = um objeto `Interaction` (com o gabarito, só no servidor até a pessoa responder),
 * a versão que o aluno pode ver (`PublicInteraction`) e a resposta dele. Textos são Markdown com fórmulas.
 */
export type Interaction =
  | { format: 'multiple_select'; options: string[]; correct: number[] }
  | { format: 'true_false'; value: boolean }
  | { format: 'numeric'; value: number; tolerance: number; unit: string }
  | { format: 'short_text'; accepted: string[]; caseSensitive: boolean }
  | { format: 'fill_blanks'; /** respostas aceitas de cada lacuna, na ordem de {{1}}, {{2}}… no enunciado */ blanks: string[][] }
  | { format: 'matching'; left: string[]; right: string[]; /** right[pairs[i]] é o par de left[i] */ pairs: number[] }
  | { format: 'ordering'; items: string[]; /** índices de items na ordem certa */ order: number[] }
  | { format: 'open_text'; expected: string; criteria: string[] };
export type InteractionFormat = Interaction['format'];
export type PublicInteraction =
  | { format: 'multiple_select'; options: string[] } | { format: 'true_false' } | { format: 'numeric'; unit: string } | { format: 'short_text' }
  | { format: 'fill_blanks'; count: number } | { format: 'matching'; left: string[]; right: string[] } | { format: 'ordering'; items: string[] } | { format: 'open_text' };
export type InteractionResponse = { positions: number[] } | { value: boolean } | { raw: string; value?: number | null } | { text: string } | { blanks: string[] } | { pairs: [number, number][] } | { order: number[] };

export const FORMAT_NAME: Record<InteractionFormat | 'multiple_choice', string> = { multiple_choice: 'Múltipla escolha', multiple_select: 'Várias corretas', true_false: 'Verdadeiro ou falso', numeric: 'Resposta numérica', short_text: 'Resposta curta', fill_blanks: 'Lacunas', matching: 'Associação', ordering: 'Ordenação', open_text: 'Discursiva' };

export function publicView(i: Interaction): PublicInteraction {
  switch (i.format) {
    case 'multiple_select': return { format: i.format, options: i.options };
    case 'numeric': return { format: i.format, unit: i.unit };
    case 'fill_blanks': return { format: i.format, count: i.blanks.length };
    case 'matching': return { format: i.format, left: i.left, right: i.right };
    case 'ordering': return { format: i.format, items: i.items };
    default: return { format: i.format };
  }
}
/** {{1}} no enunciado vira uma lacuna numerada, legível também por leitor de tela. */
export const showBlanks = (prompt: string): string => prompt.replace(/\{\{(\d{1,2})\}\}/g, '\\_\\_\\_\\_ **($1)**');
const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false });
const lines = (l: string[]) => l.join('; ');

export function describeSolution(i: Interaction): string {
  switch (i.format) {
    case 'multiple_select': return lines(i.correct.map((c) => i.options[c]!));
    case 'true_false': return i.value ? 'Verdadeiro' : 'Falso';
    case 'numeric': return `${num(i.value)}${i.unit ? ` ${i.unit}` : ''}${i.tolerance ? ` (aceita diferença de até ${num(i.tolerance)})` : ''}`;
    case 'short_text': return i.accepted[0]!;
    case 'fill_blanks': return lines(i.blanks.map((b, n) => `(${n + 1}) ${b[0]}`));
    case 'matching': return lines(i.left.map((l, n) => `${l} → ${i.right[i.pairs[n]!]}`));
    case 'ordering': return i.order.map((o, n) => `${n + 1}º ${i.items[o]}`).join('; ');
    case 'open_text': return i.expected;
  }
}
/** A resposta da pessoa em texto. Tolerante: uma resposta antiga a uma questão mudada nunca quebra a tela. */
export function describeResponse(i: Interaction, r: InteractionResponse | null): string | null {
  if (r === null) return null; const gone = '(removido)';
  switch (i.format) {
    case 'multiple_select': return 'positions' in r ? lines(r.positions.map((p) => i.options[p] ?? gone)) : null;
    case 'true_false': return 'value' in r ? (r.value ? 'Verdadeiro' : 'Falso') : null;
    case 'numeric': return 'raw' in r ? `${r.raw}${i.unit ? ` ${i.unit}` : ''}` : null;
    case 'short_text': case 'open_text': return 'text' in r ? r.text : null;
    case 'fill_blanks': return 'blanks' in r ? lines(r.blanks.map((b, n) => `(${n + 1}) ${b.trim() || 'em branco'}`)) : null;
    case 'matching': return 'pairs' in r ? lines(r.pairs.map(([a, b]) => `${i.left[a] ?? gone} → ${i.right[b] ?? gone}`)) : null;
    case 'ordering': return 'order' in r ? r.order.map((o, n) => `${n + 1}º ${i.items[o] ?? gone}`).join('; ') : null;
  }
}
/** Há resposta suficiente para verificar? */
export function isComplete(v: PublicInteraction, r: InteractionResponse | null): boolean {
  if (r === null) return false;
  switch (v.format) {
    case 'multiple_select': return 'positions' in r && r.positions.length > 0;
    case 'true_false': return 'value' in r && typeof r.value === 'boolean';
    case 'numeric': return 'raw' in r && r.raw.trim() !== '';
    case 'short_text': case 'open_text': return 'text' in r && r.text.trim() !== '';
    case 'fill_blanks': return 'blanks' in r && r.blanks.length === v.count && r.blanks.every((b) => b.trim() !== '');
    case 'matching': return 'pairs' in r && r.pairs.length === v.left.length;
    case 'ordering': return 'order' in r && r.order.length === v.items.length;
  }
}
/** Ordem embaralhada e sempre igual para a mesma semente: associação e ordenação não podem chegar já resolvidas à tela. */
export function shuffled(n: number, seed: string): number[] {
  let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ i; const j = (h >>> 0) % (i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  if (n > 1 && a.every((x, i) => x === i)) a.push(a.shift()!); return a;
}
/** Embaralha o que a pessoa vê, mantendo o gabarito. */
export function mixInteraction(i: Interaction, seed: string): Interaction {
  if (i.format === 'matching') { const p = shuffled(i.right.length, seed); return { ...i, right: p.map((x) => i.right[x]!), pairs: i.pairs.map((x) => p.indexOf(x)) }; }
  if (i.format === 'ordering') { const p = shuffled(i.items.length, seed); const shown = p.map((x) => i.order[x]!); return { ...i, items: shown.map((x) => i.items[x]!), order: i.order.map((x) => shown.indexOf(x)) }; }
  return i;
}
