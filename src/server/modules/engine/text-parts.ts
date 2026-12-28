/** Peças dos leitores de texto: decodificação, marcação do Markdown e títulos em texto puro. */
import { ExtractError } from './types';

export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes.includes(0)) throw new ExtractError('O arquivo parece binário, não texto.');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  return text.replace(/^\uFEFF/, '');
}

export interface Seg { text: string; bold: boolean }
// Inline: negrito (dois asteriscos ou dois sublinhados), `código`, [texto](url) → texto, ![img](url) → nada, itálico → texto.
export function mdInline(s: string, counters: { images: number } = { images: 0 }): Seg[] {
  const segs: Seg[] = []; let buf = ''; let bold = false; let boldMark = ''; let star = false; let i = 0;
  const flush = () => { if (buf) { segs.push({ text: buf, bold }); buf = ''; } };
  // o endereço pode ter UM nível de parênteses (ex.: wikipedia.org/wiki/X_(y)); descartado de qualquer forma
  const img = /!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/y; const link = /\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/y;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '\\' && i + 1 < s.length && /[\\`*_{}[\]()#+\-.!|>~]/.test(s[i + 1]!)) { buf += s[i + 1]; i += 2; continue; }
    if (ch === '`') { const j = s.indexOf('`', i + 1); if (j > i) { buf += s.slice(i + 1, j); i = j + 1; continue; } }
    if (ch === '!' && s[i + 1] === '[') { img.lastIndex = i; const m = img.exec(s); if (m) { counters.images++; i += m[0].length; continue; } }
    if (ch === '[') {
      link.lastIndex = i; const m = link.exec(s);
      if (m) { flush(); for (const sg of mdInline(m[1]!, counters)) segs.push({ text: sg.text, bold: sg.bold || bold }); i += m[0].length; continue; }
    }
    const two = s.slice(i, i + 2);
    if (two === '**' || two === '__') {
      if (bold && boldMark === two) { flush(); bold = false; boldMark = ''; i += 2; continue; }
      const after = s[i + 2];
      if (!bold && after !== undefined && !/\s/.test(after) && s.indexOf(two, i + 2) > i + 2) { flush(); bold = true; boldMark = two; i += 2; continue; }
    }
    if (ch === '*' && two !== '**') {
      if (star) { star = false; i++; continue; }
      const after = s[i + 1];
      if (after !== undefined && !/\s/.test(after) && s.indexOf('*', i + 1) > i + 1) { star = true; i++; continue; }
    }
    buf += ch; i++;
  }
  flush();
  return segs;
}

export function splitRow(line: string): string[] {
  let t = line.trim(); if (t.startsWith('|')) t = t.slice(1); if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells: string[] = []; let cur = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') { cur += '|'; i++; } else if (t[i] === '|') { cells.push(cur); cur = ''; } else cur += t[i];
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

const MARKER = /^\s*(?:[-•*–—]|\d{1,3}[.)]|[a-z]\)|[IVXLC]{1,6}\s*[-–—)])\s+(\S.*)$/;
const NUMBERED_HEADING = /^(\d+(?:\.\d+)+)\.?\s+\S/;
// palavra-chave + número/romano/único (+ subtítulo após traço ou dois-pontos): "Capítulo 2 - Princípios" sim; "Parte do texto" não.
const NUM = String.raw`(?:\d+|[IVXLCDM]+|[ÚU]NIC[OA])(?:\s*[-–—:.]\s*\S.*)?$`;
const KEYWORD_HEADING: [RegExp, number][] = [
  [new RegExp(String.raw`^(?:LIVRO|PARTE|UNIDADE|M[ÓO]DULO|T[ÍI]TULO)\s+${NUM}`, 'i'), 1],
  [new RegExp(String.raw`^(?:CAP[ÍI]TULO|AULA)\s+${NUM}`, 'i'), 2],
  [new RegExp(String.raw`^SUBSE[ÇC][ÃA]O\s+${NUM}`, 'i'), 4],
  [new RegExp(String.raw`^SE[ÇC][ÃA]O\s+${NUM}`, 'i'), 3],
];

export function txtHeadingLevel(line: string): number | null {
  const t = line.trim();
  if (t.length < 2 || t.length > 100 || /[.;,:]$/.test(t)) return null;
  for (const [re, lvl] of KEYWORD_HEADING) if (re.test(t)) return lvl;
  const n = NUMBERED_HEADING.exec(t);
  if (n) return Math.min(6, n[1]!.split('.').length + 1); // "2.1" fica DENTRO de "Capítulo 2"
  const letters = t.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letters.length >= 3 && t.length <= 80 && letters === letters.toUpperCase() && !MARKER.test(t)) return 2; // LINHA EM CAIXA ALTA, sozinha
  return null;
}

