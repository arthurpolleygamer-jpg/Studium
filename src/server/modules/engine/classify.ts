/**
 * Classificador curricular. Função PURA: recebe textos + dicionário + regras e devolve pontuação com evidências.
 * Ordem do desempate (aprovada em 26/12): 1) exclusão elimina só aquele assunto; 2) o termo mais específico vence; 3) diferença pequena → pessoa.
 * Nunca há desempate aleatório nem "chute": sem evidência suficiente o resultado é "pendente", com o motivo.
 */
export type TermKind = 'keyword' | 'synonym' | 'expression' | 'ambiguous' | 'exclusion';
export interface Term { nodeId: number; kind: TermKind; term: string; approved: boolean }
export interface Rule { id: number; nodeId: number; name: string; allOf: string[]; anyOf: string[]; noneOf: string[]; weight: number; version?: number }
export interface Settings { minScore: number; margin: number }
/** Pesos por tipo de termo (heurística, não calibrada; o ajuste com exemplos dos especialistas é feito na margem e no mínimo). */
export const WEIGHT: Record<Exclude<TermKind, 'exclusion'>, number> = { expression: 4, synonym: 4, keyword: 2, ambiguous: 1 };
const TITLE_FACTOR = 1.5; const OPTION_FACTOR = 0.5;

export interface Field { where: 'enunciado' | 'apoio' | 'título' | 'alternativas' | 'explicação' | 'texto'; text: string }
export interface Evidence { kind: TermKind | 'rule'; term: string; where: string; points: number; approved: boolean; /** regra usada, com a versão que valia */ rule?: { id: number; version: number } }
export interface Candidate { nodeId: number; score: number; evidence: Evidence[]; eliminated: boolean; solid: boolean }
export interface Classification { status: 'suggested' | 'pending'; reason: string; primary: number | null; secondary: number[]; candidates: Candidate[] }

/** Singular aproximado do português, só para comparar. Igual nos dois lados, então um singular "errado" não atrapalha. */
export function stem(w: string): string {
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (/(?:oes|aes|aos)$/.test(w)) return `${w.slice(0, -3)}ao`; if (/(?:ais|eis|ois|uis)$/.test(w) && w.length > 4) return `${w.slice(0, -2)}l`; if (/ns$/.test(w)) return `${w.slice(0, -2)}m`;
  if (/(?:res|zes|ses)$/.test(w) && w.length > 4) return w.slice(0, -2); return /[aeiou]s$/.test(w) ? w.slice(0, -1) : w;
}
export const tokens = (s: string): string[] => (s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}²³]+|[+=√π%]/gu) ?? []).map(stem);
export const termKey = (s: string): string => tokens(s).join(' ');

interface Entry { nodeId: number; kind: TermKind; term: string; approved: boolean }
/** Dicionário indexado pela sequência de palavras: achar os termos custa o tamanho do texto, não o do dicionário. */
export class Dictionary {
  private byKey = new Map<string, Entry[]>(); private max = 1;
  constructor(terms: readonly Term[]) {
    for (const t of terms) { const k = tokens(t.term); if (!k.length) continue; this.max = Math.max(this.max, k.length); const key = k.join(' '); (this.byKey.get(key) ?? this.byKey.set(key, []).get(key)!).push(t); }
  }
  /** Termos do texto. Dentro de um termo mais longo, o mais curto não conta: em "função quadrática", "função" sozinha não pontua. */
  find(tk: readonly string[]): { key: string; entries: Entry[] }[] {
    const hits: { s: number; e: number; key: string }[] = [];
    for (let s = 0; s < tk.length; s++) for (let n = Math.min(this.max, tk.length - s); n >= 1; n--) { const key = tk.slice(s, s + n).join(' '); if (this.byKey.has(key)) hits.push({ s, e: s + n, key }); }
    const inside = (h: (typeof hits)[number]) => hits.some((o) => o !== h && o.s <= h.s && o.e >= h.e && o.e - o.s > h.e - h.s); const out = new Map<string, Entry[]>();
    // termo de exclusão vale mesmo dentro de outro maior: "reação" elimina o assunto também em "reação química"
    for (const h of hits) { const l = this.byKey.get(h.key)!; const use = inside(h) ? l.filter((e) => e.kind === 'exclusion') : l; if (use.length && (out.get(h.key)?.length ?? 0) < use.length) out.set(h.key, use); }
    return [...out].map(([key, entries]) => ({ key, entries }));
  }
}
const has = (joined: string, term: string): boolean => { const k = termKey(term); return k !== '' && ` ${joined} `.includes(` ${k} `); };

export function classify(fields: readonly Field[], dict: Dictionary, rules: readonly Rule[], cfg: Settings): Classification {
  const by = new Map<number, { evidence: Map<string, Evidence>; out: Evidence[] }>(); const of = (n: number) => by.get(n) ?? by.set(n, { evidence: new Map(), out: [] }).get(n)!;
  for (const f of fields) {
    const factor = f.where === 'título' ? TITLE_FACTOR : f.where === 'alternativas' ? OPTION_FACTOR : 1;
    for (const { key, entries } of dict.find(tokens(f.text))) for (const e of entries) {
      const n = of(e.nodeId); if (e.kind === 'exclusion') { n.out.push({ kind: 'exclusion', term: e.term, where: f.where, points: 0, approved: e.approved }); continue; }
      const points = WEIGHT[e.kind] * factor; const old = n.evidence.get(key); // o mesmo termo conta UMA vez, no lugar que vale mais: texto longo não ganha por repetir
      if (!old || old.points < points) n.evidence.set(key, { kind: e.kind, term: e.term, where: f.where, points, approved: e.approved });
    }
  }
  const joined = fields.map((f) => tokens(f.text).join(' ')).join(' | ');
  for (const r of rules) if (r.allOf.every((t) => has(joined, t)) && (r.anyOf.length === 0 || r.anyOf.some((t) => has(joined, t))) && !r.noneOf.some((t) => has(joined, t)))
    of(r.nodeId).evidence.set(`rule ${r.id}`, { kind: 'rule', term: r.name, where: 'regra', points: r.weight, approved: true, rule: { id: r.id, version: r.version ?? 1 } });

  const all: Candidate[] = [...by].map(([nodeId, v]) => {
    const evidence = [...v.evidence.values()].sort((a, b) => b.points - a.points || a.term.localeCompare(b.term));
    // exclusão em rascunho não elimina: só termo conferido tem esse poder… mas ela impede a sugestão automática (solid = false)
    const eliminated = v.out.some((e) => e.approved); const score = Math.round(evidence.reduce((s, e) => s + e.points, 0) * 100) / 100;
    return { nodeId, score, evidence: [...v.out, ...evidence], eliminated, solid: evidence.some((e) => e.kind !== 'ambiguous') && !v.out.length };
  });
  const alive = all.filter((c) => !c.eliminated && c.score > 0).sort((a, b) => b.score - a.score || a.nodeId - b.nodeId); const dead = all.filter((c) => c.eliminated);
  const candidates = [...alive.slice(0, 6), ...dead.sort((a, b) => b.score - a.score || a.nodeId - b.nodeId).slice(0, 4)]; const top = alive[0]; const second = alive[1];
  const pending = (reason: string): Classification => ({ status: 'pending', reason, primary: null, secondary: [], candidates });
  if (!top) return pending(dead.length ? 'Todos os assuntos encontrados foram eliminados por exclusão.' : 'Nenhum termo do dicionário foi encontrado.');
  if (!top.evidence.some((e) => e.kind !== 'ambiguous' && e.kind !== 'exclusion')) return pending('Só há termos ambíguos, que não decidem sozinhos.');
  if (top.score < cfg.minScore) return pending(`Evidência fraca: ${top.score} ponto(s), e o mínimo é ${cfg.minScore}.`);
  // Duas palavras soltas ("reagentes" + "produtos") aparecem juntas em assuntos diferentes. Exige termo composto, regra ou três palavras.
  if (!top.evidence.some((e) => ['synonym', 'expression', 'rule'].includes(e.kind)) && top.evidence.filter((e) => e.kind === 'keyword').length < 3) return pending('Só há palavras soltas deste assunto; falta um termo mais específico.');
  if (second && (top.score - second.score) / top.score < cfg.margin) return pending('Dois assuntos ficaram muito próximos. Uma pessoa decide.');
  if (!top.solid) return pending('Há um termo de exclusão ainda não conferido para o assunto mais provável.');
  const sure = top.evidence.filter((e) => e.approved).reduce((s, e) => s + e.points, 0); if (sure < cfg.minScore) return pending('O dicionário deste assunto ainda não foi conferido por uma pessoa.');
  const secondary = alive.slice(1).filter((c) => c.solid && c.score >= Math.max(cfg.minScore, top.score * 0.5) && c.evidence.filter((e) => e.approved && e.kind !== 'ambiguous').reduce((s, e) => s + e.points, 0) >= cfg.minScore).slice(0, 3).map((c) => c.nodeId);
  return { status: 'suggested', reason: '', primary: top.nodeId, secondary, candidates };
}
