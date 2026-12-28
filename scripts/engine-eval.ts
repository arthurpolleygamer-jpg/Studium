/**
 * Mede o motor nos documentos de uma pasta. Uso:
 *   npm run engine:eval                      pasta tests/corpus
 *   npm run engine:eval -- /minha/pasta      cada arquivo X precisa de X.expected.json
 *   npm run engine:eval -- --modelo prova.pdf   cria prova.pdf.expected.json a partir da leitura, para uma pessoa CORRIGIR
 *   opções: --detalhes (termos e pontos de cada decisão)  --json saida.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { evaluateFolder, printReport } from './engine-corpus';
import { detectFormat, extractRaw } from '../src/server/modules/engine/extract';
import { recognize } from '../src/server/modules/engine/recognize';

const args = process.argv.slice(2); const flag = (n: string) => { const i = args.indexOf(n); if (i < 0) return null; const v = args[i + 1] ?? ''; args.splice(i, ['--json', '--modelo'].includes(n) ? 2 : 1); return v; };
const model = flag('--modelo'); const json = flag('--json'); const details = flag('--detalhes') !== null;
if (model) {
  const bytes = new Uint8Array(fs.readFileSync(model)); const f = detectFormat(bytes, model); if (!f) throw new Error('Formato não aceito.'); const d = await extractRaw(bytes, f); const r = recognize(d.blocks, d.title); const out = `${model}.expected.json`; if (fs.existsSync(out)) throw new Error(`${out} já existe; não vou sobrescrever a conferência de ninguém.`);
  fs.writeFileSync(out, JSON.stringify({ file: path.basename(model), review: 'NÃO CONFERIDO: rascunho gerado pelo próprio motor. Corrija contra o documento e escreva aqui quem conferiu.', headings: r.blocks.filter((b) => b.type === 'heading').map((b) => b.text), paragraphs: r.elements.flatMap((e) => (e.kind === 'section' ? e.data.parts.filter((p) => !['table', 'formula'].includes(p.type)).map((p) => p.text) : [])), tables: r.blocks.flatMap((b) => (b.cells ? [b.cells] : [])), formulas: r.blocks.filter((b) => b.type === 'formula').map((b) => b.text), questions: r.elements.flatMap((e) => (e.kind === 'question' ? [{ number: e.data.number ?? '?', kind: e.data.kind, statement: e.data.statement, options: e.data.options.map((o) => o.text), key: e.data.correct === null ? null : e.data.options[e.data.correct]!.label, topic: null }] : [])), duplicates: [] }, null, 1)); console.log(`Criado ${out}. Corrija antes de medir.`);
} else { const res = await evaluateFolder(path.resolve(args[0] ?? path.join(import.meta.dirname, '../tests/corpus'))); printReport(res, details); if (json) fs.writeFileSync(json, JSON.stringify(res, null, 1)); }
