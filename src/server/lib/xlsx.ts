/**
 * Leitura SOMENTE LEITURA de .xlsx (primeira planilha). Nada é executado: fórmulas não são
 * avaliadas (usa-se o valor em cache) e macros/vínculos externos são ignorados.
 * Defesas: limite de tamanho do arquivo, de entradas, de bytes DESCOMPACTADOS (zip bomb,
 * checado pelo tamanho declarado, que o JSZip confere ao descompactar) e recusa de DTD/ENTITY.
 */
import JSZip from 'jszip';
import { TabularError, DEFAULT_LIMITS, type Table, type TableLimits } from './csv';

const MAX_FILE = 2 * 1024 * 1024;
const MAX_ENTRIES = 200;
const MAX_UNCOMPRESSED = 20 * 1024 * 1024;

export const isZip = (b: Uint8Array): boolean => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e === 'amp') return '&'; if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'quot') return '"'; if (e === 'apos') return "'";
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
  });

const colIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref.replace(/[^A-Za-z]/g, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function textOf(xml: string): string {
  // junta todos os <t> (texto simples e "rich text"); ignora fonéticos <rPh>
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of clean.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) out += decode(m[1]!);
  return out;
}

async function readEntry(zip: JSZip, name: string, budget: { used: number }): Promise<string | null> {
  const f = zip.file(name);
  if (!f) return null;
  const declared = (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  if (typeof declared !== 'number') throw new TabularError('Arquivo .xlsx não reconhecido.');
  budget.used += declared;
  if (budget.used > MAX_UNCOMPRESSED) throw new TabularError('Planilha descompactada grande demais.');
  const txt = await f.async('string');
  if (/<!DOCTYPE|<!ENTITY/i.test(txt)) throw new TabularError('Planilha com DTD/ENTITY não é aceita.');
  return txt;
}

export async function readXlsx(bytes: Uint8Array, limits: TableLimits = DEFAULT_LIMITS): Promise<Table> {
  if (bytes.length > MAX_FILE) throw new TabularError('Arquivo maior que 2 MB.');
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new TabularError('Arquivo .xlsx inválido ou corrompido.'); }
  if (Object.keys(zip.files).length > MAX_ENTRIES) throw new TabularError('Planilha com entradas demais.');
  const budget = { used: 0 };

  // primeira planilha: workbook.xml + rels (cai em sheet1.xml se faltar)
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = await readEntry(zip, 'xl/workbook.xml', budget);
  const rels = await readEntry(zip, 'xl/_rels/workbook.xml.rels', budget);
  const rid = wb?.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  if (rid && rels) {
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (m[0].includes(` Id="${rid}"`)) {
        const t = m[0].match(/\bTarget="([^"]+)"/)?.[1];
        if (t) sheetPath = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
      }
    }
  }
  if (/\.\.|^\//.test(sheetPath)) throw new TabularError('Caminho de planilha inválido.');
  const sheet = await readEntry(zip, sheetPath, budget);
  if (sheet === null) throw new TabularError('Planilha sem dados.');

  const sst = await readEntry(zip, 'xl/sharedStrings.xml', budget);
  const shared: string[] = [];
  if (sst) for (const m of sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]!));

  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cm of rm[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]!; const inner = cm[2] ?? '';
      const ref = attrs.match(/\br="([A-Za-z]+\d+)"/)?.[1];
      const idx = ref ? colIndex(ref) : cells.length;
      if (idx < 0 || idx >= limits.maxColumns) throw new TabularError(`Colunas demais (máx. ${limits.maxColumns}).`);
      const t = attrs.match(/\bt="([^"]+)"/)?.[1];
      let v = '';
      if (t === 'inlineStr') v = textOf(inner);
      else {
        const raw = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        if (raw !== undefined) {
          if (t === 's') v = shared[Number(raw)] ?? '';
          else if (t === 'b') v = raw === '1' ? 'TRUE' : 'FALSE';
          else v = decode(raw);
        }
      }
      if (v.length > limits.maxCellChars) throw new TabularError(`Célula grande demais (máx. ${limits.maxCellChars} caracteres).`);
      while (cells.length < idx) cells.push('');
      cells[idx] = v;
    }
    if (cells.some((c) => c !== '')) rows.push(cells);
    if (rows.length > limits.maxRows + 1) throw new TabularError(`Linhas demais (máx. ${limits.maxRows}).`);
  }
  const header = rows.shift();
  if (!header) throw new TabularError('Planilha vazia.');
  const width = header.length;
  return { header: header.map((h) => h.trim()), rows: rows.map((r) => Array.from({ length: Math.max(width, r.length) }, (_, i) => r[i] ?? '')) };
}
