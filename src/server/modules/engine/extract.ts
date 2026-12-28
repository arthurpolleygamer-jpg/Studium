/** Porta de entrada da extração: qualquer formato aceito → RawDocument. */
import { DEFAULT_LIMITS, parseCsv, restoreFormula, TabularError } from '../../lib/csv';
import { decodeText, mdInline, splitRow, txtHeadingLevel } from './text-parts';
import { ExtractError, LIMITS } from './types';
import { readDocxLines } from './extract-docx';
import { extractPdf } from './extract-pdf';
import { groupLines, type Line } from './group';
import { normalizeLine } from './normalize';
import { P } from './patterns';
import type { Format, RawBlock, RawDocument, RecordQuestion } from './types';


export function detectFormat(bytes: Uint8Array, filename: string): Format | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(filename)?.[1]?.toLowerCase(); const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (head.includes('%PDF-')) return ext === 'pdf' ? 'pdf' : null;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return ext === 'docx' ? 'docx' : null;
  return ({ txt: 'txt', text: 'txt', md: 'md', markdown: 'md', csv: 'csv', json: 'json' } as Record<string, Format>)[ext ?? ''] ?? null;
}

const splitLines = (t: string): string[] => t.replace(/\t/g, '    ').split(/\r\n|\r|\n/);
function textLines(text: string): Line[] {
  const out: Line[] = []; let gap = true; const ls = splitLines(text); const long = Math.max(0, ...ls.map((l) => l.length));
  ls.forEach((l, i) => {
    if (!l.trim()) { gap = true; return; }
    const alone = gap && !(ls[i + 1] ?? '').trim(); const t = l.trim();
    const level = alone && !P.strongQuestion.test(t) && !P.option.test(t) && !P.keyHeading.test(t) ? txtHeadingLevel(t) : null;
    out.push({ raw: l, page: null, gap, level, short: t.length < Math.min(long, 90) * 0.75 }); gap = false;
  });
  return out;
}
function markdownLines(text: string): { lines: Line[]; images: number } {
  const out: Line[] = []; const c = { images: 0 }; let gap = true; let fence = false; const ls = splitLines(text);
  const clean = (s: string) => mdInline(s, c).map((x) => x.text).join('');
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!;
    if (/^ {0,3}(```|~~~)/.test(l)) { fence = !fence; gap = true; continue; }
    if (!l.trim()) { gap = true; continue; }
    if (fence) { out.push({ raw: l, page: null, gap: true }); continue; } // código: linha a linha, intacto
    const h = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) { out.push({ raw: l, clean: clean(h[2]!), page: null, gap: true, level: P.strongQuestion.test(h[2]!) ? null : h[1]!.length }); gap = true; continue; }
    if (/^ {0,3}(=+|-{3,}|\*{3,})\s*$/.test(l)) { const p = out[out.length - 1]; if (p && !gap && /^ {0,3}(=+|-+)\s*$/.test(l)) p.level = l.includes('=') ? 1 : 2; gap = true; continue; }
    if (l.includes('|') && /^ *\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|? *$/.test(ls[i + 1] ?? '')) {
      const rows = [splitRow(l).map(clean)]; let j = i + 2; while (j < ls.length && ls[j]!.includes('|')) { rows.push(splitRow(ls[j]!).map(clean)); j++; }
      out.push({ raw: ls.slice(i, j).join('\n'), page: null, gap: true, cells: rows }); i = j - 1; gap = true; continue;
    }
    const before = c.images; const quoted = l.replace(/^ {0,3}>\s?/, '').replace(/^\s*[-*+]\s+(?=[(\[]?[A-Ea-e][)\].]\s)/, ''); // "- a) texto": o marcador da lista não faz parte da alternativa
    const segs = mdInline(quoted, c); const t = segs.map((x) => x.text).join('');
    out.push({ raw: l, clean: t, page: null, gap, bold: segs.length > 0 && segs.every((x) => x.bold || !x.text.trim()), ...(c.images > before ? { image: true } : {}), short: /(?: {2}|\\)$/.test(l) }); gap = false;
  }
  return { lines: out, images: c.images };
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const COLUMNS: Record<string, string[]> = {
  number: ['numero', 'number', 'n', 'questao'], statement: ['enunciado', 'prompt', 'pergunta', 'statement', 'texto'], correct: ['gabarito', 'correct', 'correta', 'resposta', 'answer', 'alternativa_correta'],
  explanation: ['explicacao', 'explanation', 'comentario', 'resolucao', 'justificativa'], source: ['fonte', 'source', 'origem'],
};
const pick = (r: Record<string, string>, k: string): string => { for (const n of COLUMNS[k]!) if (r[n]?.trim()) return r[n]!.trim(); return ''; };
function record(r: Record<string, string>): RecordQuestion | null {
  const statement = pick(r, 'statement'); if (!statement) return null;
  const options = ['a', 'b', 'c', 'd', 'e'].map((l) => (r[`option_${l}`] ?? r[`alternativa_${l}`] ?? r[`opcao_${l}`] ?? r[l] ?? '').trim());
  while (options.length && !options[options.length - 1]) options.pop();
  return { number: pick(r, 'number') || null, statement, options, correct: pick(r, 'correct'), explanation: pick(r, 'explanation'), source: pick(r, 'source') };
}
const recordBlock = (raw: string, q: RecordQuestion): RawBlock => ({ kind: 'record', raw, text: normalizeLine(q.statement).text, ops: [], page: null, level: null, bold: false, gap: true, zone: 'body', record: q });

function extractCsv(text: string): RawDocument {
  let t; try { t = parseCsv(text, { ...DEFAULT_LIMITS, maxRows: 2000 }); } catch (e) { if (e instanceof TabularError) throw new ExtractError(e.message); throw e; }
  const heads = t.header.map(norm); const warnings: string[] = []; const blocks: RawBlock[] = []; let skipped = 0;
  if (!heads.some((h) => COLUMNS['statement']!.includes(h))) {
    const cells = [t.header, ...t.rows];
    return { title: null, pages: null, warnings: ['Nenhuma coluna de enunciado foi encontrada; a planilha entrou como tabela.'], blocks: [{ kind: 'table', raw: text, text: cells.map((r) => r.join(' | ')).join('\n'), ops: [], page: null, level: null, bold: false, gap: true, zone: 'body', cells }] };
  }
  for (const row of t.rows) { const r = Object.fromEntries(heads.map((h, i) => [h, restoreFormula(row[i] ?? '')])); const q = record(r); if (q) blocks.push(recordBlock(row.join(' ; '), q)); else skipped++; }
  if (skipped) warnings.push(`${skipped} linha(s) sem enunciado ficaram de fora.`);
  return { title: null, blocks, pages: null, warnings };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
function extractJson(text: string): RawDocument {
  let j: unknown; try { j = JSON.parse(text); } catch { throw new ExtractError('JSON malformado.'); }
  const root = (j ?? {}) as Record<string, unknown>; const list = Array.isArray(j) ? j : (root['questoes'] ?? root['questions']); const sections = Array.isArray(j) ? undefined : (root['secoes'] ?? root['sections']);
  if (!Array.isArray(list) && !Array.isArray(sections)) throw new ExtractError('JSON sem a estrutura esperada: uma lista de questões, ou um objeto com "questoes" e/ou "secoes".');
  const blocks: RawBlock[] = []; let skipped = 0;
  for (const s of (Array.isArray(sections) ? sections : []) as unknown[]) {
    const o = (s ?? {}) as Record<string, unknown>; const title = str(o['titulo'] ?? o['title']); const body = str(o['texto'] ?? o['text']);
    if (title) blocks.push(...groupLines([{ raw: title, page: null, gap: true, level: Math.min(6, Math.max(1, Number(o['nivel'] ?? o['level']) || 1)) }]));
    if (body) blocks.push(...groupLines(textLines(body)));
  }
  for (const q of (Array.isArray(list) ? list : []) as unknown[]) {
    const o = (q ?? {}) as Record<string, unknown>; const flat: Record<string, string> = {}; for (const [k, v] of Object.entries(o)) if (typeof v !== 'object') flat[norm(k)] = str(v);
    const r = record(flat); const raw = o['alternativas'] ?? o['options'] ?? o['opcoes'];
    if (!r) { skipped++; continue; }
    if (Array.isArray(raw)) r.options = raw.slice(0, 10).map((x) => (typeof x === 'object' && x ? str((x as Record<string, unknown>)['texto'] ?? (x as Record<string, unknown>)['text']) : str(x)));
    else if (raw && typeof raw === 'object') r.options = Object.keys(raw).sort().map((k) => str((raw as Record<string, unknown>)[k]));
    blocks.push(recordBlock(JSON.stringify(q), r));
  }
  return { title: str(root['titulo'] ?? root['title']) || null, blocks, pages: null, warnings: skipped ? [`${skipped} item(ns) sem enunciado ficaram de fora.`] : [] };
}

export async function extractRaw(bytes: Uint8Array, format: Format): Promise<RawDocument> {
  if (bytes.length === 0) throw new ExtractError('Arquivo vazio.');
  let doc: RawDocument;
  if (format === 'pdf') doc = await extractPdf(bytes);
  else if (format === 'docx') { const d = await readDocxLines(bytes); doc = { title: null, pages: null, warnings: d.warnings, blocks: groupLines(d.lines).filter((b) => b.text || b.cells) }; }
  else {
    const text = decodeText(bytes); if (text.length > LIMITS.maxTextChars) throw new ExtractError('Texto grande demais para uma única fonte; divida por capítulo.');
    if (format === 'csv') doc = extractCsv(text); else if (format === 'json') doc = extractJson(text);
    else if (format === 'md') { const m = markdownLines(text); doc = { title: null, pages: null, blocks: groupLines(m.lines).filter((b) => b.text || b.cells), warnings: m.images ? [`${m.images} imagem(ns) do Markdown ficaram de fora.`] : [] }; }
    else doc = { title: null, pages: null, blocks: groupLines(textLines(text)), warnings: [] };
  }
  for (const b of doc.blocks) if (b.cells) { b.cells = b.cells.map((r) => r.map((c) => normalizeLine(c).text)); b.text = b.cells.map((r) => r.join(' | ')).join('\n'); }
  if (!doc.blocks.length) throw new ExtractError('Não foi encontrado texto neste arquivo (vazio ou só com imagens).');
  if (doc.blocks.length > LIMITS.maxBlocks * 4) throw new ExtractError('Documento com blocos demais. Divida por capítulo.');
  doc.title ??= doc.blocks.filter((b) => b.level !== null).sort((a, b) => a.level! - b.level!)[0]?.text ?? null;
  return doc;
}
