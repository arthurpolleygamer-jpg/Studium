/** Word (.docx) → linhas, uma por parágrafo, com a numeração AUTOMÁTICA escrita ("1.", "A)"): ela não está no texto do arquivo. */
import { child, childrenOf, type XNode } from '../../lib/xml-lite';
import { headingFromName, isOn, openDocx, val, type StyleInfo } from './docx-file';
import { ExtractError, LIMITS } from './types';
import type { Line } from './group';

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ'; const SUB = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'; const ASC = '0123456789+-=()n';
const shift = (t: string, to: string): string => ([...t].every((c) => c === '−' || (ASC.includes(c) && ASC.indexOf(c) < [...to].length)) ? [...t].map((c) => [...to][ASC.indexOf(c === '−' ? '-' : c)]!).join('') : t);

const roman = (n: number): string => { let r = ''; for (const [v, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][]) while (n >= v) { r += s; n -= v; } return r; };
const letter = (n: number): string => { let r = ''; while (n > 0) { n--; r = String.fromCharCode(97 + (n % 26)) + r; n = Math.floor(n / 26); } return r; };
const fmt = (kind: string, n: number): string => (kind === 'lowerLetter' ? letter(n) : kind === 'upperLetter' ? letter(n).toUpperCase() : kind === 'lowerRoman' ? roman(n).toLowerCase() : kind === 'upperRoman' ? roman(n) : kind === 'decimalZero' ? String(n).padStart(2, '0') : String(n));

/** Contadores de lista do Word: por lista e nível, com "%1.%2" no texto do marcador. */
class Numbering {
  private levels = new Map<string, Map<number, { fmt: string; text: string; start: number }>>(); private nums = new Map<string, { abs: string; over: Map<number, number> }>(); private counters = new Map<string, number[]>(); private started = new Set<string>();
  constructor(root: XNode | null) {
    if (!root) return;
    for (const a of childrenOf(root, 'w:abstractNum')) this.levels.set(a.attrs['w:abstractNumId'] ?? '', new Map(childrenOf(a, 'w:lvl').map((l) => [Number(l.attrs['w:ilvl'] ?? 0), { fmt: val(child(l, 'w:numFmt')) ?? 'decimal', text: val(child(l, 'w:lvlText')) ?? '%1.', start: Number(val(child(l, 'w:start')) ?? 1) }])));
    for (const n of childrenOf(root, 'w:num')) this.nums.set(n.attrs['w:numId'] ?? '', { abs: val(child(n, 'w:abstractNumId')) ?? '', over: new Map(childrenOf(n, 'w:lvlOverride').flatMap((o) => { const s = val(child(o, 'w:startOverride')); return s === undefined ? [] : [[Number(o.attrs['w:ilvl'] ?? 0), Number(s)] as [number, number]]; })) });
  }
  next(numId: string, lvl: number): string {
    const num = this.nums.get(numId); const defs = num && this.levels.get(num.abs); const def = defs?.get(lvl); if (!num || !defs || !def) return '';
    if (def.fmt === 'bullet') return '•'; if (def.fmt === 'none') return '';
    const c = this.counters.get(num.abs) ?? []; const first = !this.started.has(`${numId}|${lvl}`) && num.over.has(lvl); this.started.add(`${numId}|${lvl}`);
    c[lvl] = first ? num.over.get(lvl)! : c[lvl] === undefined ? def.start : c[lvl]! + 1; c.length = lvl + 1; this.counters.set(num.abs, c);
    return def.text.replace(/%(\d)/g, (_, d: string) => { const k = Number(d) - 1; return fmt(defs.get(k)?.fmt ?? 'decimal', c[k] ?? defs.get(k)?.start ?? 1); });
  }
}

/** Equação do Word (OMML) em uma linha: fração, potência, índice e raiz com notação explícita, para nada se perder. */
function math(n: XNode): string {
  const kids = (x: XNode | undefined) => (x ? x.children.map(math).join('') : ''); const wrap = (s: string) => (/^[\p{L}\d]$|^\d+$/u.test(s) ? s : `(${s})`);
  switch (n.name) {
    case 'm:t': return n.children.map((t) => t.text).join('');
    case 'm:f': return `${wrap(kids(child(n, 'm:num')))}/${wrap(kids(child(n, 'm:den')))}`;
    case 'm:sSup': { const e = kids(child(n, 'm:sup')); const s = shift(e, SUP); return kids(child(n, 'm:e')) + (s !== e ? s : `^${wrap(e)}`); }
    case 'm:sSub': { const e = kids(child(n, 'm:sub')); const s = shift(e, SUB); return kids(child(n, 'm:e')) + (s !== e ? s : `_${wrap(e)}`); }
    case 'm:rad': { const d = kids(child(n, 'm:deg')); return `${d ? `${shift(d, SUP)}` : ''}√${wrap(kids(child(n, 'm:e')))}`; }
    case 'm:d': return `(${childrenOf(n, 'm:e').map(kids).join('; ')})`;
    default: return /Pr$/.test(n.name) ? '' : n.children.map(math).join('');
  }
}

export async function readDocxLines(bytes: Uint8Array): Promise<{ lines: Line[]; warnings: string[] }> {
  const { body, styles, numberingRoot } = await openDocx(bytes); const numbering = new Numbering(numberingRoot); const lines: Line[] = []; let images = 0; let boxes = 0; let cells = 0;
  const chain = (id: string | undefined): StyleInfo[] => { const out: StyleInfo[] = []; let cur = id; for (let d = 0; cur && d < 8; d++) { const s = styles.get(cur); if (!s) break; out.push(s); cur = s.basedOn ?? undefined; } return out; };
  interface Run { text: string; bold: boolean }
  const runs = (n: XNode, out: Run[], hit: { image: boolean }): void => {
    for (const c of n.children) {
      if (c.name === 'w:r') {
        const pr = child(c, 'w:rPr') ?? c; const style = val(child(pr, 'w:rStyle')) ?? ''; const align = val(child(pr, 'w:vertAlign')); let t = '';
        for (const e of c.children) {
          if (e.name === 'w:t') t += e.children.map((x) => x.text).join(''); else if (e.name === 'w:tab') t += '\t'; else if (e.name === 'w:br' || e.name === 'w:cr') t += '\n'; else if (e.name === 'w:noBreakHyphen') t += '-';
          else if (e.name === 'w:drawing' || e.name === 'w:pict' || e.name === 'w:object') { images++; hit.image = true; } else if (e.name === 'mc:AlternateContent') { boxes++; hit.image = true; }
        }
        if (align === 'superscript') t = shift(t, SUP); else if (align === 'subscript') t = shift(t, SUB); else { const pos = Number(val(child(pr, 'w:position')) ?? 0); if (pos) t = shift(t, pos > 0 ? SUP : SUB); } // o LibreOffice grava expoente como deslocamento
        if (t) out.push({ text: t, bold: isOn(child(pr, 'w:b')) || /^strong$/i.test(styles.get(style)?.name ?? style) });
      } else if (c.name === 'm:oMath' || c.name === 'm:oMathPara') { const t = math(c); if (t) out.push({ text: t, bold: false }); }
      else if (['w:hyperlink', 'w:ins', 'w:smartTag', 'w:sdt', 'w:sdtContent', 'w:fldSimple'].includes(c.name)) runs(c, out, hit);
    }
  };
  const paragraph = (p: XNode): void => {
    const pr = child(p, 'w:pPr') ?? p; const sid = val(child(pr, 'w:pStyle')); const ch = chain(sid); let level: number | null = null;
    for (const s of ch) { level = headingFromName(s.name); if (level !== null) break; }
    const outline = val(child(pr, 'w:outlineLvl')); if (level === null && outline !== undefined && /^[0-5]$/.test(outline)) level = Number(outline) + 1;
    const num = child(pr, 'w:numPr'); const own = num ? val(child(num, 'w:numId')) : undefined; const numId = own ?? ch.find((s) => s.numId)?.numId ?? null;
    const rs: Run[] = []; const hit = { image: false }; runs(p, rs, hit); const text = rs.map((r) => r.text).join('');
    if (!text.trim()) { if (hit.image) lines.push({ raw: '', page: null, gap: true, image: true }); return; }
    const label = numId && numId !== '0' ? numbering.next(numId, Number(val(child(num ?? pr, 'w:ilvl')) ?? 0)) : '';
    const bold = rs.every((r) => r.bold || !r.text.trim()); const parts = text.split('\n').filter((t) => t.trim()); const ownLines = parts.length > 1;
    parts.forEach((t, i) => lines.push({ raw: (i === 0 && label ? `${label} ` : '') + t, page: null, gap: i === 0, bold, level, short: ownLines, ...(i === 0 && hit.image ? { image: true } : {}) }));

  };
  const cellText = (tc: XNode): string => { const out: string[] = []; const walk = (n: XNode) => { for (const c of n.children) { if (c.name === 'w:p') { const r: Run[] = []; runs(c, r, { image: false }); out.push(r.map((x) => x.text).join('')); } else if (['w:tbl', 'w:tr', 'w:tc', 'w:sdt', 'w:sdtContent'].includes(c.name)) walk(c); } }; walk(tc); return out.join(' ').trim(); };
  const visit = (n: XNode): void => {
    for (const el of n.children) {
      if (el.name === 'w:p') paragraph(el);
      else if (el.name === 'w:tbl') {
        const rows = childrenOf(el, 'w:tr').map((tr) => childrenOf(tr, 'w:tc').map(cellText)).filter((r) => r.some(Boolean)); cells += rows.flat().length;
        if (cells > LIMITS.maxTableCells) throw new ExtractError(`Tabelas com células demais (máx. ${LIMITS.maxTableCells}).`);
        if (rows.length) lines.push({ raw: rows.map((r) => r.join('\t')).join('\n'), page: null, gap: true, cells: rows });
      } else if (el.name === 'w:sdt') { const c = child(el, 'w:sdtContent'); const toc = JSON.stringify(child(el, 'w:sdtPr')?.children.map((x) => x.children.map((y) => y.attrs)) ?? '').includes('Table of Contents'); if (c && !toc) visit(c); }
    }
  };
  visit(body);
  const warnings: string[] = [];
  if (images) warnings.push(`${images} imagem(ns) ou desenho(s) não foram trazidos; confira no documento original.`);
  if (boxes) warnings.push(`${boxes} caixa(s) de texto não foram lidas; confira no documento original.`);
  return { lines, warnings };
}
