import fs from 'node:fs';
import path from 'node:path';
import { Dictionary, type Term } from '../src/server/modules/engine/classify';
import { evaluate, type Evaluation, type Expected, type Tally } from '../src/server/modules/engine/evaluation';
import { detectFormat, extractRaw } from '../src/server/modules/engine/extract';
import { recognize } from '../src/server/modules/engine/recognize';

const KINDS = ['keyword', 'synonym', 'expression', 'ambiguous', 'exclusion'] as const;
/** Dicionário do arquivo de rascunhos, tratado como conferido: mede a QUALIDADE dos termos. No app, termo sem conferência não sugere. */
export function fileDictionary(file = path.join(import.meta.dirname, '../content-drafts/termos-etapa-1.txt')): { dict: Dictionary; slugs: Map<number, string>; terms: Term[] } {
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => l.split('|')); const terms = rows.flatMap((f, i) => KINDS.flatMap((kind, j) => f[j + 2]!.split(';').map((x) => x.trim()).filter(Boolean).map((term): Term => ({ nodeId: i, kind, term, approved: true })))); return { dict: new Dictionary(terms), terms, slugs: new Map(rows.map((r, i) => [i, r[0]!])) };
}
export type Results = { file: string; review: string; result: Evaluation }[];
export async function evaluateFolder(dir: string, terms = fileDictionary()): Promise<Results> {
  const out: Results = []; const settings = { minScore: 4, margin: 0.25 };
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.expected.json')).sort()) { const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Expected; const bytes = new Uint8Array(fs.readFileSync(path.join(dir, e.file))); const d = await extractRaw(bytes, detectFormat(bytes, e.file)!); out.push({ file: e.file, review: e.review, result: evaluate(d, recognize(d.blocks, d.title), e, { dict: terms.dict, slugs: terms.slugs, rules: [], settings }) }); }
  return out;
}
const sum = (r: Results, f: (e: Evaluation) => Tally) => r.map((x) => f(x.result)).reduce((a, t) => ({ ok: a.ok + t.ok, expected: a.expected + t.expected }), { ok: 0, expected: 0 });
export function totals(r: Results) {
  const t = (f: (e: Evaluation) => Tally) => { const s = sum(r, f); return `${s.ok}/${s.expected}`; }; const n = (f: (e: Evaluation) => number) => r.reduce((s, x) => s + f(x.result), 0);
  return {
    'A. extração': { títulos: t((e) => e.extraction.headings), 'parágrafos preservados': t((e) => e.extraction.paragraphs), tabelas: t((e) => e.extraction.tables), fórmulas: t((e) => e.extraction.formulas), 'palavras perdidas': n((e) => e.extraction.lost.length) },
    'B. estrutura': { questões: t((e) => e.structure.questions), 'questões inventadas': n((e) => e.structure.questions.extra.length), 'limites exatos': t((e) => e.structure.boundaries), alternativas: t((e) => e.structure.options), gabaritos: t((e) => e.structure.keys), 'gabaritos inventados': n((e) => e.structure.invented.length), 'explicações e respostas': t((e) => e.structure.explanations) },
    'C. classificação': { 'sugestão certa': n((e) => e.classification.right), 'sugestão ERRADA': n((e) => e.classification.wrong.length), 'pendente, como devia': n((e) => e.classification.pendingRight), 'pendente com o certo entre os candidatos': n((e) => e.classification.pendingWithCandidate), 'pendente sem o certo': n((e) => e.classification.pendingWithout) },
    'D. duplicidade': { 'pares encontrados': `${n((e) => e.duplicates.found)}/${n((e) => e.duplicates.expected)}`, 'pares a mais': n((e) => e.duplicates.unexpected.length) },
  } as Record<string, Record<string, string | number>>;
}
export function printReport(r: Results, details = false): void {
  for (const x of r) {
    const e = x.result; const bad = [...e.extraction.headings.wrong, ...e.extraction.paragraphs.wrong, ...e.extraction.tables.wrong, ...e.extraction.formulas.wrong, ...e.extraction.lost.map((w) => `palavra perdida: ${w}`), ...e.structure.questions.wrong, ...e.structure.questions.extra.map((q) => `questão a mais: ${q}`), ...e.structure.boundaries.wrong, ...e.structure.options.wrong, ...e.structure.keys.wrong, ...e.structure.invented.map((k) => `GABARITO INVENTADO ${k}`), ...e.structure.explanations.wrong, ...e.classification.wrong, ...e.duplicates.missed.map((d) => `repetição não vista: ${d}`), ...e.duplicates.unexpected.map((d) => `repetição a mais: ${d}`)];
    console.log(`\n${x.file} (${e.extraction.blocks} blocos) ${bad.length ? '' : 'sem falhas'}`); bad.forEach((b) => console.log(`  - ${b}`)); if (details) for (const t of e.classification.trace) { console.log(`  · ${t.item}: ${t.status === 'suggested' ? t.suggested : `pendente. ${t.reason}`} [esperado: ${t.expected ?? 'pendente'}]`); t.candidates.slice(0, 3).forEach((c) => console.log(`      ${c.topic} ${c.score}${c.eliminated ? ' ELIMINADO' : ''}: ${c.terms.join('; ')}`)); }
  }
  for (const [k, v] of Object.entries(totals(r))) { console.log(`\n${k}`); for (const [n, x] of Object.entries(v)) console.log(`  ${n}: ${x}`); } const no = r.filter((x) => /falta conferência|NÃO CONFERIDO/i.test(x.review)).length; if (no) console.log(`\nAtenção: ${no} de ${r.length} resultados esperados ainda não foram conferidos por uma pessoa da disciplina.`);
}
