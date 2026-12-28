/** Duplicidades por comparação de texto (sem IA). Só APONTA; nada é apagado nem fundido. */
import { createHash } from 'node:crypto';
import { compareKey } from './normalize';
import type { QuestionContent, SectionContent } from './types';

export type Match = 'identical' | 'equivalent' | 'similar' | 'excerpt';
export interface Fingerprinted { ref: string; raw: string; key: string; options: string; shingles: Set<string>; kind: 'question' | 'section' }
export const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const SIZE = 3;
export function shingles(key: string): Set<string> { const w = key.split(' '); const s = new Set<string>(); if (w.length < SIZE) { s.add(key); return s; } for (let i = 0; i + SIZE <= w.length; i++) s.add(w.slice(i, i + SIZE).join(' ')); return s; }

/** Alternativas entram ordenadas: a mesma questão com as alternativas embaralhadas é equivalente. */
export function questionPrint(ref: string, q: Pick<QuestionContent, 'statement' | 'options'>): Fingerprinted {
  const key = compareKey(q.statement); const options = q.options.map((o) => compareKey(o.text)).sort().join('|');
  return { ref, raw: q.statement.trim() + q.options.map((o) => `|${o.text.trim()}`).join(''), key, options, shingles: shingles(key), kind: 'question' };
}
export function sectionPrint(ref: string, s: Pick<SectionContent, 'parts'>): Fingerprinted { const raw = s.parts.map((p) => p.text).join('\n'); const key = compareKey(raw); return { ref, raw, key, options: '', shingles: shingles(key), kind: 'section' }; }
export const fingerprint = (p: Fingerprinted): string => sha(`${p.kind}|${p.key}|${p.options}`);

const digits = (k: string): string => (k.match(/\d+/g) ?? []).join(' ');
export function compare(a: Fingerprinted, b: Fingerprinted): { match: Match; score: number; note: string } | null {
  if (a.kind !== b.kind || !a.key || !b.key) return null; if (a.raw === b.raw) return { match: 'identical', score: 1, note: 'Texto idêntico.' };
  if (a.key === b.key) {
    if (a.kind === 'section' || a.options === b.options) return { match: 'equivalent', score: 1, note: 'Mesmo texto; muda só acento, pontuação, espaço ou a ordem das alternativas.' };
    return { match: 'similar', score: 0.95, note: 'Mesmo enunciado, com alternativas diferentes.' };
  }
  let common = 0; const [s, l] = a.shingles.size < b.shingles.size ? [a.shingles, b.shingles] : [b.shingles, a.shingles]; for (const x of s) if (l.has(x)) common++;
  const jaccard = common / (s.size + l.size - common); const inside = common / s.size;
  const how = ` ${common} de ${s.size + l.size - common} trechos de três palavras em comum.`; const nums = (k: string) => digits(k).split(' '); const diff = nums(a.key).map((x, i) => [x, nums(b.key)[i]]).filter(([x, y]) => x !== y).slice(0, 4).map(([x, y]) => `${x} e ${y}`).join('; ');
  if (jaccard >= 0.6) return { match: 'similar', score: round(jaccard), note: digits(a.key) !== digits(b.key) && a.key.replace(/\d+/g, '#') === b.key.replace(/\d+/g, '#') ? `Mesmo texto com números diferentes (${diff}): pode ser uma variação legítima.` : `Textos muito parecidos:${how}` };
  if (s.size >= 12 && inside >= 0.8) return { match: 'excerpt', score: round(inside), note: `Um texto aparece quase inteiro dentro do outro: ${common} de ${s.size} trechos de três palavras.` };
  return null;
}
const round = (n: number) => Math.round(n * 100) / 100;

/** Índice por trechos: só compara quem tem algo em comum. */
export class PrintIndex {
  private items: Fingerprinted[] = []; private byShingle = new Map<string, number[]>();
  add(p: Fingerprinted): void { const i = this.items.push(p) - 1; for (const s of p.shingles) (this.byShingle.get(s) ?? this.byShingle.set(s, []).get(s)!).push(i); }
  search(p: Fingerprinted, limit = 5): { ref: string; match: Match; score: number; note: string }[] {
    const count = new Map<number, number>(); for (const s of p.shingles) { const l = this.byShingle.get(s); if (l && l.length <= 2000) for (const i of l) count.set(i, (count.get(i) ?? 0) + 1); }
    const rank: Record<Match, number> = { identical: 0, equivalent: 1, similar: 2, excerpt: 3 };
    return [...count].filter(([i]) => this.items[i]!.ref !== p.ref).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 60)
      .flatMap(([i]) => { const o = this.items[i]!; const c = compare(p, o); return c ? [{ ref: o.ref, ...c }] : []; }).sort((a, b) => rank[a.match] - rank[b.match] || b.score - a.score || a.ref.localeCompare(b.ref)).slice(0, limit);
  }
}
