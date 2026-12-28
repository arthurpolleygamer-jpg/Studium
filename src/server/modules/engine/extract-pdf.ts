/**
 * PDF com texto selecionável → linhas na ordem de leitura. O PDF só guarda "este texto nesta posição": linhas, colunas, tabelas e
 * títulos são deduzidos da geometria. Nada é executado (sem JavaScript, sem formulários, sem rede). PDF digitalizado é recusado com aviso.
 */
import { ExtractError } from './types';
import { groupLines, type Line } from './group';
import { P } from './patterns';
import type { RawDocument } from './types';

export const PDF_LIMITS = { maxPages: 400, maxItems: 400_000 } as const;
interface Item { s: string; x: number; y: number; w: number; size: number; bold: boolean }
interface Frag { items: Item[]; x: number; r: number; y: number; size: number; text: string; bold: boolean }
interface PLine { frags: Frag[]; x: number; r: number; y: number; size: number; text: string; bold: boolean; page: number; top: number; cells?: string[][] }

/** Fontes antigas do LaTeX entregam ligaduras como caracteres de controle. Apagá-los transformaria "tráfico" em "tráco"; o que não se reconhece vira \uFFFD, visível. */
const CONTROL: Record<string, string> = { '\u001B': 'ff', '\u001C': 'fi', '\u001D': 'fl', '\u001E': 'ffi', '\u001F': 'ffl', '\u000B': 'ff', '\u000C': 'fi', '\u000D': 'fl', '\u000E': 'ffi', '\u000F': 'ffl', '\u0088': '•' };
const glyphs = (s: string): string => s.replace(/[\u0001-\u0008\u000B-\u001F\u0080-\u009F]/g, (c) => CONTROL[c] ?? '\uFFFD');
const SUP: Record<string, string> = Object.fromEntries([...'0123456789+-=()n'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ'][i]!]));
const SUB: Record<string, string> = Object.fromEntries([...'0123456789+-=()'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'][i]!]));
/** Expoente e índice existem no PDF só como "letra menor, mais acima ou abaixo". Sem isto, x² viraria x2. */
function script(it: Item, base: { y: number; size: number }): string {
  if (it.size > base.size * 0.82 || !it.s.trim()) return it.s;
  const d = (it.y - base.y) / base.size; const map = d > 0.18 ? SUP : d < -0.06 ? SUB : null;
  return map && [...it.s.trim()].every((c) => c in map) ? [...it.s.trim()].map((c) => map[c]).join('') : it.s;
}

interface Rule { x: number; r: number; y: number }
/** Traços horizontais finos da página (barra de fração, teto da raiz, linha de cabeçalho), já na posição real. */
function horizontalRules(fn: number[], args: any[], O: Record<string, number>, x0: number, y0: number): Rule[] {
  const out: Rule[] = []; let m = [1, 0, 0, 1, 0, 0]; const stack: number[][] = []; const mul = (a: number[], b: number[]) => [a[0]! * b[0]! + a[2]! * b[1]!, a[1]! * b[0]! + a[3]! * b[1]!, a[0]! * b[2]! + a[2]! * b[3]!, a[1]! * b[2]! + a[3]! * b[3]!, a[0]! * b[4]! + a[2]! * b[5]! + a[4]!, a[1]! * b[4]! + a[3]! * b[5]! + a[5]!];
  for (let i = 0; i < fn.length && out.length < 5000; i++) {
    if (fn[i] === O['save']) stack.push(m); else if (fn[i] === O['restore']) m = stack.pop() ?? m; else if (fn[i] === O['transform']) m = mul(m, Array.from(args[i] as ArrayLike<number>));
    else if (fn[i] === O['constructPath']) { const b = args[i]?.[2] as ArrayLike<number> | null; if (!b || m[1] || m[2]) continue; const xs = [m[0]! * b[0]! + m[4]!, m[0]! * b[2]! + m[4]!]; const ys = [m[3]! * b[1]! + m[5]!, m[3]! * b[3]! + m[5]!]; if (Math.abs(ys[0]! - ys[1]!) <= 1.6 && Math.abs(xs[0]! - xs[1]!) >= 2.5) out.push({ x: Math.min(...xs) - x0, r: Math.max(...xs) - x0, y: (ys[0]! + ys[1]!) / 2 - y0 }); }
  }
  return out;
}
const group = (s: string) => (/^[\p{L}\p{N}.,]+[²³¹⁰⁴-⁹₀-₉]*$/u.test(s) ? s : `(${s})`);
/** Fração vira (a + b)/2 e raiz vira √(…): o que no papel é posição, no texto precisa ser símbolo. */
function flattenMath(items: Item[], rules: Rule[]): Item[] {
  let list = items; const text = (l: Item[]) => { const s = [...l].sort((a, b) => a.x - b.x); const base = s.reduce((a, b) => (b.size > a.size ? b : a)); let t = ''; let end = s[0]!.x; for (const i of s) { if (t && i.x - end > base.size * 0.17) t += ' '; t += script(i, base).trim(); end = i.x + i.w; } return t; };
  for (const u of [...rules].sort((a, b) => a.r - a.x - (b.r - b.x))) { // de dentro para fora
    const w = u.r - u.x; if (w > 260) continue;
    const root = list.find((i) => i.s.trim() === '√' && Math.abs(i.x + i.w - u.x) < 3 && Math.abs(i.y - u.y) < i.size * 1.3);
    if (root) list = list.flatMap((i) => { // "144 + 2" vem num pedaço só, mas o teto da raiz cobre apenas o 144
      if (i === root || i.x < u.x - 2.5 || i.x >= u.r || i.x + i.w <= u.r + 2.5 || i.y >= u.y || u.y - i.y > i.size * 1.9) return [i]; const n = i.s.length; let cutAt = -1; let best = Infinity; for (let k = 1; k < n; k++) if (i.s[k] === ' ') { const d = Math.abs(i.x + (i.w * k) / n - u.r); if (d < best) { best = d; cutAt = k; } } if (cutAt < 0) return [i]; const w1 = u.r - i.x; return [{ ...i, s: i.s.slice(0, cutAt), w: w1 }, { ...i, s: i.s.slice(cutAt + 1), x: u.r + i.size * 0.25, w: i.w - w1 - i.size * 0.25 }];
    });
    const inside = list.filter((i) => i.s.trim() && i.x >= u.x - 2.5 && i.x + i.w <= u.r + 2.5 && Math.abs(i.y - u.y) < i.size * 1.9);
    const below = inside.filter((i) => i.y < u.y - i.size * 0.35); const above = inside.filter((i) => i.y > u.y + 0.5);
    if (root && below.length) { const y = below.reduce((a, b) => (b.size > a.size ? b : a)); list = [...list.filter((i) => i !== root && !below.includes(i)), { s: `√${group(text(below))}`, x: root.x, y: y.y, w: u.r - root.x, size: y.size, bold: false }]; continue; }
    if (!above.length || !below.length) continue; const near = above.filter((i) => i.y - u.y < i.size * 0.9); const under = below.filter((i) => u.y - i.y < i.size * 1.35); const span = (l: Item[]) => Math.max(...l.map((i) => i.x + i.w)) - Math.min(...l.map((i) => i.x)); if (!near.length || !under.length || Math.max(span(near), span(under)) < w * 0.6 || /\p{L}{4,}/u.test(text(near) + text(under))) continue; // palavra sobre traço é sublinhado ou tabela
    const neighbor = list.filter((i) => !inside.includes(i) && i.s.trim() && Math.abs(i.y + i.size * 0.25 - u.y) < i.size * 0.35).sort((a, b) => Math.min(Math.abs(a.x - u.r), Math.abs(a.x + a.w - u.x)) - Math.min(Math.abs(b.x - u.r), Math.abs(b.x + b.w - u.x)))[0]; const size = neighbor?.size ?? near[0]!.size;
    list = [...list.filter((i) => !near.includes(i) && !under.includes(i)), { s: `${group(text(near))}/${group(text(under))}`, x: u.x, y: neighbor?.y ?? u.y - size * 0.25, w, size, bold: false }];
  }
  return list;
}

function toFrags(items: Item[], split: number | null): Frag[] {
  // 1) agrupa por linha de base; letra pequena (expoente) entra na linha da letra grande vizinha
  const rows: { y: number; size: number; items: Item[] }[] = [];
  for (const it of [...items].sort((a, b) => b.size - a.size || b.y - a.y)) {
    const row = rows.find((r) => Math.abs(r.y - it.y) <= (it.size < r.size * 0.82 ? r.size * 0.55 : Math.min(r.size, it.size) * 0.25)
      && (it.size >= r.size * 0.82 || r.items.some((o) => it.x >= o.x - 1 && it.x - (o.x + o.w) < r.size * 0.6)));
    if (row) row.items.push(it); else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  const frags: Frag[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x); let cur: Item[] = [];
    const flush = () => {
      if (!cur.length) return; let text = ''; let end = cur[0]!.x;
      const big = cur.filter((c) => c.size >= row.size * 0.82 && c.s.trim());
      for (const c of cur) { const s = script(c, row); if (text && c.x - end > row.size * 0.17 && !/\s$/.test(text) && !/^\s/.test(s)) text += ' '; text += s; end = Math.max(end, c.x + c.w); }
      if (text.trim()) frags.push({ items: cur, x: cur[0]!.x, r: end, y: row.y, size: row.size, text, bold: big.length > 0 && big.every((c) => c.bold) });
      cur = [];
    };
    let end = -Infinity;
    for (const it of row.items) { if (!it.s.trim()) { if (it.w > row.size * 1.6) { flush(); end = -Infinity; } else if (cur.length) { cur.push(it); } continue; } if (cur.length && (it.x - end > row.size * 1.6 || (split !== null && end <= split + 1 && it.x >= split - 1 && it.x - end > 5))) flush(); cur.push(it); end = Math.max(it.x + it.w, cur.length > 1 ? end : -Infinity); }
    flush();
  }
  return frags.sort((a, b) => b.y - a.y || a.x - b.x);
}

/** Corredor vertical vazio no meio da página = duas colunas. Medido linha a linha, ANTES de juntar pedaços: no LaTeX o corredor tem só 10 pontos. */
function gutter(items: Item[], width: number): number | null {
  const rows = new Map<number, Item[]>(); for (const i of items) if (i.s.trim()) { const k = Math.round(i.y / 3); const l = rows.get(k) ?? rows.get(k - 1) ?? rows.get(k + 1); if (l) l.push(i); else rows.set(k, [i]); }
  if (rows.size < 8) return null; const all = [...rows.values()].map((r) => r.sort((a, b) => a.x - b.x)); let best: { x: number; cross: number } | null = null;
  for (let x = width * 0.35; x <= width * 0.65; x += 1.5) {
    let cross = 0; let left = 0; let right = 0;
    for (const r of all) {
      const l = r.filter((i) => i.x + i.w <= x + 1); const g = r.filter((i) => i.x >= x - 1); const end = Math.max(-Infinity, ...l.map((i) => i.x + i.w)); const start = Math.min(Infinity, ...g.map((i) => i.x));
      if (l.length + g.length < r.length || (l.length && g.length && start - end < 7)) { cross++; continue; } // coluna de TEXTO tem linhas quase da largura da coluna; tabela só tem células curtas
      if (l.length && end - l[0]!.x > width * 0.24) left++; if (g.length && Math.max(...g.map((i) => i.x + i.w)) - start > width * 0.24) right++;
    }
    if (left < 3 || right < 3 || cross > all.length * 0.2) continue; if (!best || cross < best.cross) best = { x, cross };
  }
  return best?.x ?? null;
}

function readingOrder(frags: Frag[], g: number | null): Frag[][] {
  if (g === null) return [frags];
  const out: Frag[][] = []; let left: Frag[] = []; let right: Frag[] = []; let full: Frag[] = [];
  const flushCols = () => {
    // trecho que terminou em duas colunas EQUILIBRADAS e, abaixo de um espaço, uma linha curta à esquerda: ela vem depois das duas
    let tail: Frag[] = []; if (left.length > 4 && right.length > 4) { const low = Math.min(...right.filter((f) => !/^\s*\d{1,4}\s*$/.test(f.text)).map((f) => f.y)); for (let i = left.length - 1; i > 0; i--) { const a = left[i - 1]!; const b = left[i]!; if (b.y >= low - b.size * 0.5) break; if (a.y - b.y > Math.max(a.size, b.size) * 1.7 && Math.abs(a.y - low) < b.size * 2.6) { tail = left.slice(i); left = left.slice(0, i); break; } } }
    if (left.length) out.push(left); if (right.length) out.push(right); if (tail.length) out.push(tail); left = []; right = [];
  };
  for (const f of frags) {
    if (f.x < g - 3 && f.r > g + 3) { flushCols(); full.push(f); continue; }
    if (full.length) { out.push(full); full = []; }
    (f.r <= g + 3 ? left : right).push(f);
  }
  if (full.length) out.push(full); flushCols();
  return out;
}

const OPTION = /^\s*[(\[]?([A-Ea-e])\s?[)\].]\s*\S/;
/** Alternativas em duas colunas ("a) … c) …" na mesma linha): uma por linha, na ordem das letras. */
function explodeOptions(lines: PLine[]): void {
  for (let i = 0; i < lines.length; i++) {
    const at = i; const parts: Frag[] = []; while (i < lines.length && lines[i]!.frags.every((f) => OPTION.test(f.text)) && lines[i]!.frags.length >= (parts.length && lines[i]!.frags.length === 1 ? 1 : 2)) parts.push(...lines[i++]!.frags);
    if (parts.length < 3) { i = at; continue; } const letter = (f: Frag) => OPTION.exec(f.text)![1]!.toUpperCase(); const l = parts.map(letter); if ([...l].sort().join('') !== 'ABCDE'.slice(0, l.length)) { i = at; continue; }
    const top = lines[at]!; lines.splice(at, i - at, ...parts.sort((a, b) => letter(a).localeCompare(letter(b))).map((f, k) => ({ ...top, frags: [f], text: f.text, x: f.x, r: f.r, bold: f.bold, size: f.size, y: top.y - k * f.size * 1.2 }))); i = at + parts.length - 1;
  }
}
/** Tabela sem bordas: se uma linha tem colunas bem separadas, as vizinhas são cortadas nas mesmas posições quando houver um vão ali. */
function alignColumns(lines: PLine[]): void {
  const cut = (l: PLine, starts: number[]): Frag[] | null => {
    const items = l.frags.flatMap((f) => f.items).filter((i) => i.s.trim()).sort((a, b) => a.x - b.x); const groups: Item[][] = starts.map(() => []); for (const i of items) { let k = 0; starts.forEach((s, j) => { if (i.x >= s - 5) k = j; }); groups[k]!.push(i); }
    if (groups.some((g) => !g.length)) return null; for (let k = 1; k < groups.length; k++) if (groups[k]![0]!.x - Math.max(...groups[k - 1]!.map((i) => i.x + i.w)) < 4 || Math.abs(groups[k]![0]!.x - starts[k]!) > 5) return null;
    return groups.map((g) => ({ ...toFrags(g.map((i) => ({ ...i })), null)[0]!, items: g, text: toFrags(g, null).map((f) => f.text).join(' '), x: g[0]!.x, r: Math.max(...g.map((i) => i.x + i.w)) }));
  };
  for (let i = 0; i < lines.length; i++) {
    const n = lines[i]!.frags.length; if (n < 2) continue; const starts = lines[i]!.frags.map((f) => f.x); let best = starts;
    for (const j of [i - 2, i - 1, i + 1, i + 2]) { const l = lines[j]; if (l && l.frags.length >= best.length && Math.abs(l.y - lines[i]!.y) < l.size * 6) best = l.frags.length > best.length ? l.frags.map((f) => f.x) : best; }
    for (const dir of [-1, 1]) for (let j = i + dir; lines[j] && Math.abs(lines[j]!.y - lines[j - dir]!.y) < lines[i]!.size * 2.2; j += dir) { const l = lines[j]!; if (l.frags.length >= best.length) continue; const c = cut(l, best); if (!c) break; l.frags = c; l.text = c.map((f) => f.text).join('   '); }
    if (lines[i]!.frags.length < best.length) { const c = cut(lines[i]!, best); if (c) { lines[i]!.frags = c; lines[i]!.text = c.map((f) => f.text).join('   '); } }
  }
}

function toLines(frags: Frag[], page: number, height: number): PLine[] {
  const lines: PLine[] = [];
  for (const f of frags) {
    const l = lines[lines.length - 1];
    if (l && Math.abs(l.y - f.y) < Math.min(l.size, f.size) * 0.3) { l.frags.push(f); l.r = Math.max(l.r, f.r); l.x = Math.min(l.x, f.x); l.bold = l.bold && f.bold; l.size = Math.max(l.size, f.size); } else lines.push({ frags: [f], x: f.x, r: f.r, y: f.y, size: f.size, text: '', bold: f.bold, page, top: height - f.y });
  }
  for (const l of lines) { l.frags.sort((a, b) => a.x - b.x); l.text = l.frags.map((f) => f.text).join('   '); }
  explodeOptions(lines); alignColumns(lines);
  // tabela: 3+ linhas seguidas com o mesmo número de células (2+) começando nas mesmas posições
  const out: PLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const n = lines[i]!.frags.length; let j = i;
    const same = (a: PLine, b: PLine) => b.frags.length === n && a.frags.every((f, k) => Math.abs(f.x - b.frags[k]!.x) < 9 || Math.abs(f.r - b.frags[k]!.r) < 9 || Math.abs(f.x + f.r - b.frags[k]!.x - b.frags[k]!.r) < 14) && a.y - b.y < a.size * 3.2;
    if (n >= 2 && !/^[A-E(\[]?\s*[A-E]\s*[).]/.test(lines[i]!.text)) while (j + 1 < lines.length && same(lines[j]!, lines[j + 1]!)) j++;
    if (j - i >= 2 || (j - i === 1 && n >= 4)) { const rows = lines.slice(i, j + 1); out.push({ ...lines[i]!, text: rows.map((r) => r.text).join('\n'), cells: rows.map((r) => r.frags.map((f) => f.text.trim())) }); i = j; } else out.push(lines[i]!);
  }
  return out;
}

export async function extractPdf(bytes: Uint8Array): Promise<RawDocument> {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let doc;
  try {
    doc = await pdf.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, fontExtraProperties: true, useSystemFonts: false, enableXfa: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, verbosity: 0, stopAtErrors: false }).promise;
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === 'PasswordException') throw new ExtractError('Este PDF está protegido por senha. Envie uma cópia sem senha.');
    throw new ExtractError('PDF inválido ou corrompido.');
  }
  if (doc.numPages > PDF_LIMITS.maxPages) throw new ExtractError(`PDF com páginas demais (máx. ${PDF_LIMITS.maxPages}). Divida o arquivo.`);
  const pages: { lines: PLine[]; height: number; images: number; /** linha desenhada sob o cabeçalho e sobre o rodapé */ head: number; foot: number }[] = []; let total = 0; let chars = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n); const vp = page.getViewport({ scale: 1 }); const tc = await page.getTextContent(); const ops = await page.getOperatorList();
    const bold = new Map<string, boolean>();
    const isBold = (f: string) => { if (!bold.has(f)) { const font = ((): { name?: string; bold?: boolean; black?: boolean } | null => { try { return page.commonObjs.get(f) as { name?: string }; } catch { return null; /* fonte ainda não resolvida */ } })(); bold.set(f, Boolean(font?.bold || font?.black) || /bold|black|heavy|negrit|(?:^|\+)(?:cmbx|ecbx|sfbx|sfsx|cmssbx)/i.test(font?.name ?? '')); } return bold.get(f)!; };
    const [x0 = 0, y0 = 0] = page.view; const items: Item[] = [];
    for (const it of tc.items) {
      if (!('str' in it) || it.str === '') continue;
      if (++total > PDF_LIMITS.maxItems) throw new ExtractError('PDF com texto demais para uma única fonte. Divida o arquivo.');
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = it.transform as number[]; if (Math.abs(b) > Math.abs(a) * 0.3) continue; // texto girado (marca-d'água, lateral)
      const size = Math.hypot(c, d) || Math.abs(a); if (size < 1) continue;
      items.push({ s: glyphs(it.str), x: e - x0, y: f - y0, w: it.width, size, bold: isBold(it.fontName) }); chars += it.str.trim().length;
    }
    const O = pdf.OPS; const images = ops.fnArray.filter((k: number) => k === O.paintImageXObject || k === O.paintInlineImageXObject).length;
    const rules = horizontalRules(ops.fnArray, ops.argsArray, O as unknown as Record<string, number>, x0, y0); const flat = flattenMath(items, rules); const g = gutter(flat, vp.width); const lines = readingOrder(toFrags(flat, g), g).flatMap((f) => toLines(f, n, vp.height));
    const wide = rules.filter((r) => r.r - r.x > vp.width * 0.5).map((r) => vp.height - r.y); pages.push({ lines, height: vp.height, images, head: Math.max(-1, ...wide.filter((t) => t < vp.height * 0.12)), foot: Math.min(Infinity, ...wide.filter((t) => t > vp.height * 0.9)) }); page.cleanup();
  }
  await doc.loadingTask.destroy();
  const empty = pages.flatMap((p, i) => (p.lines.length === 0 && p.images > 0 ? [i + 1] : []));
  if (chars < 20 || empty.length > pages.length * 0.5) throw new ExtractError('Este PDF parece digitalizado (as páginas são fotos, sem texto selecionável). Este tipo ainda não é aceito.');

  // tamanho do corpo do texto = o mais usado, contado em letras
  const weight = new Map<number, number>(); for (const p of pages) for (const l of p.lines) { const k = Math.round(l.size * 2) / 2; weight.set(k, (weight.get(k) ?? 0) + l.text.length); }
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  const boldSizes = new Set(pages.flatMap((p) => p.lines.filter((l) => l.bold || /^\s*\d+(?:\.\d+)+\.?\s+\S/.test(l.text)).map((l) => Math.round(l.size * 2) / 2))); const NUMBERED = /^\s*\d+(?:\.\d+)+\.?\s+\S/; const bigger = [...weight.keys()].filter((s) => s >= body * 1.05 && (s >= body * 1.15 || boldSizes.has(s))).sort((a, b) => b - a); const levelOf = (l: PLine): number | null => { if (l.cells || l.text.length > 160 || (l.size < body * 1.15 && !l.bold && !NUMBERED.test(l.text))) return null; const k = bigger.indexOf(Math.round(l.size * 2) / 2); return k < 0 ? null : Math.min(6, k + 1); };

  // cabeçalho e rodapé: mesmo texto (só o número da página pode mudar, e só na ponta) na MESMA altura, em 2+ páginas e em pelo menos 40% delas.
  // Linha que parece questão, alternativa ou gabarito nunca é cabeçalho: na dúvida o texto fica no corpo, onde uma pessoa o vê.
  const isContent = (t: string) => P.option.test(t) || P.strongQuestion.test(t) || P.weakQuestion.test(t) || P.inlineKey.test(t) || P.bareOption.test(t);
  const key = (l: PLine) => l.text.replace(/\s+/g, ' ').trim().replace(/^\d+\s*|\s*\d+$/g, '').toLowerCase(); const seen = new Map<string, Set<number>>();
  const band = (l: PLine, h: number): string | null => (isContent(l.text.trim()) ? null : l.top < h * 0.1 ? 'header' : l.top > h * 0.91 ? 'footer' : null); const slots = (l: PLine, b: string) => [Math.floor(l.top / 6), Math.floor(l.top / 6 + 0.5) + 0.5].map((y) => `${b}|${y}|${key(l)}`);
  pages.forEach((p, i) => p.lines.forEach((l) => { const b = band(l, p.height); if (b) for (const k of slots(l, b)) (seen.get(k) ?? seen.set(k, new Set()).get(k)!).add(i); }));
  const min = Math.max(2, Math.ceil(pages.length * 0.4)); const lines: Line[] = [];
  pages.forEach((p, i) => {
    let prev: PLine | null = null; const maxR = new Map<number, number>();
    for (const l of p.lines) { const col = l.x < p.height * 0.35 ? 0 : 1; maxR.set(col, Math.max(maxR.get(col) ?? 0, l.r)); }
    for (const l of p.lines) {
      const ruled = l.top < p.head ? 'header' : l.top > p.foot ? 'footer' : null; const b = band(l, p.height); const zone = ruled && !isContent(l.text.trim()) ? ruled : b && (slots(l, b).some((k) => (seen.get(k)?.size ?? 0) >= min) || (/^[-–—\s]*\d{1,4}[-–—\s]*$/.test(l.text) && (pages.length > 1 || b === 'footer'))) ? (b as 'header' | 'footer') : 'body';
      const dy: number = prev ? prev.y - l.y : 0; const sameCol = prev !== null && dy > 0;
      const gap: boolean = prev === null ? /[.!?:]$/.test(lines[lines.length - 1]?.raw.trim() ?? '.') : sameCol ? dy > Math.max(prev.size, l.size) * 1.75 || (l.x - prev.x > l.size * 1.2 && l.x - prev.x < l.size * 6 && /[.!?:]$/.test(prev.text.trim())) : /[.!?:]$/.test(prev.text.trim());
      lines.push({ raw: l.text, page: i + 1, gap, bold: l.bold, level: levelOf(l), zone, short: l.r < (maxR.get(l.x < p.height * 0.35 ? 0 : 1) ?? 0) * 0.8, ...(l.cells ? { cells: l.cells } : {}) });
      if (zone === 'body') prev = l;
    }
    if (p.images) lines.push({ raw: '', page: i + 1, gap: true, image: true });
  });
  const warnings: string[] = []; const withImages = pages.flatMap((p, i) => (p.images ? [i + 1] : []));
  if (withImages.length) warnings.push(`Há imagens nas páginas ${short(withImages)}. O texto dentro delas não é lido; confira no documento original.`);
  if (empty.length) warnings.push(`As páginas ${short(empty)} não têm texto selecionável e ficaram de fora.`);
  const blocks = groupLines(lines).filter((b) => b.text || b.cells);
  const first = blocks.filter((b) => b.page === 1 && b.level !== null).sort((a, b) => a.level! - b.level!)[0];
  return { title: first?.text ?? null, blocks, pages: pages.length, warnings };
}
const short = (n: number[]): string => (n.length > 12 ? `${n.slice(0, 12).join(', ')} e outras ${n.length - 12}` : n.join(', '));
