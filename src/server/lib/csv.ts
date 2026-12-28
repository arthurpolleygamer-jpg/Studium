/** CSV (RFC 4180 + conveniências do Excel brasileiro): aceita `;`, `,` ou tab, BOM, CRLF, aspas. */

export class TabularError extends Error {}

export interface Table { header: string[]; rows: string[][] }
export interface TableLimits { maxRows: number; maxColumns: number; maxCellChars: number }
export const DEFAULT_LIMITS: TableLimits = { maxRows: 500, maxColumns: 40, maxCellChars: 20_000 };

/** Escolhe o separador pela 1ª linha (fora de aspas): o mais frequente entre `;` `,` e tab. */
export function detectDelimiter(text: string): string {
  let inQ = false; const count: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  for (const ch of text) {
    if (ch === '"') inQ = !inQ;
    else if (!inQ && (ch === '\n' || ch === '\r')) break;
    else if (!inQ && ch in count) count[ch]!++;
  }
  const best = (Object.entries(count) as [string, number][]).sort((a, b) => b[1] - a[1] || (a[0] === ';' ? -1 : 1))[0]!;
  return best[1] > 0 ? best[0] : ';';
}

export function parseCsv(input: string, limits: TableLimits = DEFAULT_LIMITS): Table {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const d = detectDelimiter(text);
  const all: string[][] = [];
  let row: string[] = []; let cell = ''; let inQ = false; let afterQuote = false; let any = false;
  const endCell = () => {
    if (cell.length > limits.maxCellChars) throw new TabularError(`Célula grande demais (máx. ${limits.maxCellChars} caracteres).`);
    row.push(cell); cell = ''; afterQuote = false;
    if (row.length > limits.maxColumns) throw new TabularError(`Colunas demais (máx. ${limits.maxColumns}).`);
  };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0] === '' && !any)) all.push(row); // ignora linha totalmente vazia
    row = []; any = false;
    if (all.length > limits.maxRows + 1) throw new TabularError(`Linhas demais (máx. ${limits.maxRows}).`);
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else { inQ = false; afterQuote = true; }
      } else cell += ch;
      if (cell.length > limits.maxCellChars) throw new TabularError(`Célula grande demais (máx. ${limits.maxCellChars} caracteres).`);
      continue;
    }
    if (ch === '"' && cell === '' && !afterQuote) { inQ = true; any = true; continue; }
    if (ch === d) { any = true; endCell(); continue; }
    if (ch === '\r' || ch === '\n') { if (ch === '\r' && text[i + 1] === '\n') i++; endRow(); continue; }
    if (afterQuote) throw new TabularError('Texto após aspas de fechamento (aspas mal formadas).');
    cell += ch; any = true;
  }
  if (inQ) throw new TabularError('Aspas não fechadas.');
  if (cell !== '' || row.length > 0 || any) endRow();
  const header = all.shift();
  if (!header) throw new TabularError('Arquivo vazio.');
  return { header: header.map((h) => h.trim()), rows: all };
}

/** Células que uma planilha executaria como fórmula ganham um apóstrofo à frente (CSV injection). */
export function neutralizeFormula(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}
/** Inverso de neutralizeFormula, para reimportar um arquivo exportado. */
export function restoreFormula(v: string): string {
  return /^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v;
}

export function toCsv(header: string[], rows: string[][], delimiter = ';'): string {
  const esc = (raw: string) => {
    const v = neutralizeFormula(raw);
    return /["\r\n]/.test(v) || v.includes(delimiter) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const lines = [header, ...rows].map((r) => r.map(esc).join(delimiter));
  return '﻿' + lines.join('\r\n') + '\r\n'; // BOM: o Excel reconhece UTF-8
}
