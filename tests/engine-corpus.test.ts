/** Regressão do motor: mede os documentos de tests/corpus e compara com a referência. Só pode melhorar. Para aceitar uma melhora: ATUALIZAR=1. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { evaluateFolder, fileDictionary, totals, type Results } from '../scripts/engine-corpus';
import { classify, Dictionary } from '../src/server/modules/engine/classify';

const DIR = path.join(import.meta.dirname, 'corpus'); const BASE = path.join(DIR, 'referencia.json');
describe('documentos de teste (resultado esperado escrito à parte)', () => {
  let r: Results; before(async () => { r = await evaluateFolder(DIR); });
  it('o que nunca pode acontecer: gabarito errado, gabarito inventado, questão inventada, texto perdido', () => { for (const x of r) { const s = x.result.structure; assert.deepEqual(s.keys.wrong.filter((w) => !/lido nenhum/.test(w)), [], x.file); assert.deepEqual(s.invented, [], x.file); assert.deepEqual(s.questions.extra, [], x.file); assert.deepEqual(x.result.extraction.lost, [], x.file); } });
  it('nenhuma medida piorou em relação à referência, documento por documento', () => {
    const now = Object.fromEntries(r.map((x) => { const e = x.result; const t = (a: { ok: number }) => a.ok; return [x.file, { titulos: t(e.extraction.headings), paragrafos: t(e.extraction.paragraphs), tabelas: t(e.extraction.tables), formulas: t(e.extraction.formulas), questoes: t(e.structure.questions), limites: t(e.structure.boundaries), alternativas: t(e.structure.options), gabaritos: t(e.structure.keys), explicacoes: t(e.structure.explanations), certas: e.classification.right, erradas: -e.classification.wrong.length, pares: e.duplicates.found, paresAMais: -e.duplicates.unexpected.length }]; }));
    if (process.env['ATUALIZAR'] === '1' || !fs.existsSync(BASE)) fs.writeFileSync(BASE, JSON.stringify(now, null, 1)); const base = JSON.parse(fs.readFileSync(BASE, 'utf8')) as Record<string, Record<string, number>>; const worse: string[] = []; for (const [f, m] of Object.entries(base)) for (const [k, v] of Object.entries(m)) if (((now[f] as Record<string, number> | undefined)?.[k] ?? -99) < v) worse.push(`${f}: ${k} era ${v}, agora ${(now[f] as Record<string, number> | undefined)?.[k]}`); assert.deepEqual(worse, []);
  });
  it('as quatro medidas saem separadas, sem nota geral, e cada decisão tem motivo ou evidência', () => { assert.deepEqual(Object.keys(totals(r)), ['A. extração', 'B. estrutura', 'C. classificação', 'D. duplicidade']); for (const x of r) for (const t of x.result.classification.trace) assert.ok(t.status === 'pending' ? t.reason : t.candidates[0]!.terms.length, `${x.file} ${t.item}`); });
  it('a medição percebe um dicionário estragado (senão ela não serviria para nada)', async () => { const d = fileDictionary(); const bad = { ...d, dict: new Dictionary(d.terms.map((t) => ({ ...t, nodeId: (t.nodeId + 1) % 78 }))) }; const x = await evaluateFolder(DIR, bad); assert.ok(x.reduce((s, y) => s + y.result.classification.wrong.length, 0) > 15); assert.ok(classify); });
});
