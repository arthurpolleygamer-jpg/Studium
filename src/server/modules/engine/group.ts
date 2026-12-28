/** Linhas → blocos. Uma linha abre bloco novo quando há espaço antes, muda o estilo ou começa com um marcador conhecido. */
import { joinLines, normalizeLine, vocabulary } from './normalize';
import { P } from './patterns';
import type { RawBlock } from './types';

export interface Line {
  raw: string; page: number | null; gap: boolean; bold?: boolean; level?: number | null; zone?: RawBlock['zone']; cells?: string[][]; image?: boolean;
  /** a linha termina bem antes da margem (fim de parágrafo, verso, item curto) */
  short?: boolean;
  /** versão já limpa de marcação (Markdown); ausente = normaliza `raw` */
  clean?: string;
}

const LABELS = [P.strongQuestion, P.weakQuestion, P.option, P.inlineKey, P.textAnswer, P.explanation, P.source, P.keyHeading, P.sharedText, P.listItem, P.note, P.example, P.examTag];
/** Palavra que é título sozinha na linha, mesmo sem espaço em volta. */
const isTitleLine = (t: string): boolean => P.references.test(t) || P.keyHeading.test(t) || (P.exercises.test(t) && t.length <= 40 && !/[.?!:;,]$/.test(t));
const opensBlock = (t: string): boolean => LABELS.some((re) => re.test(t));

/** "A texto", sem ponto nem parêntese (estilo ENEM): só vale quando as linhas formam A, B, C, D em ordem. */
export function bareRuns(texts: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < texts.length; i++) {
    if (P.bareOption.exec(texts[i]!)?.[1] !== 'A') continue;
    const at = [i]; let want = 66; let restarted = false;
    for (let j = i + 1; j < texts.length && j - at[at.length - 1]! <= 12 && want <= 69; j++) {
      const l = P.bareOption.exec(texts[j]!)?.[1];
      if (P.strongQuestion.test(texts[j]!)) break;
      if (l === 'A' && want === 66) { restarted = true; break; } // um "A" mais próximo do "B" é o começo certo
      if (l === String.fromCharCode(want)) { at.push(j); want++; }
    }
    if (!restarted && at.length >= 4) { at.forEach((x) => out.add(x)); i = at[at.length - 1]!; }
  }
  return out;
}

/** "(a) Um   (b) Dois" numa linha e "(c) Três   (d) Quatro" na outra: cada rótulo em sequência abre a própria linha. */
export function splitOptionLines(lines: readonly Line[]): Line[] {
  return lines.flatMap((l) => {
    const t = l.clean ?? l.raw; const m = /^\s*([(\[]?)([A-Da-d])(\s?[)\]])/.exec(t); if (!m || l.cells) return [l]; const lower = m[2] === m[2]!.toLowerCase(); const cuts = [0]; let want = m[2]!.charCodeAt(0) + 1;
    for (const x of t.matchAll(/\s([(\[]?)([A-Ea-e])(\s?[)\]])\s*\S/g)) if (x[2]!.charCodeAt(0) === want && x[1] === m[1] && (x[2] === x[2]!.toLowerCase()) === lower) { cuts.push(x.index); want++; }
    return cuts.length === 1 ? [l] : cuts.map((c, i): Line => { const part = t.slice(c, cuts[i + 1]).trim(); const { clean: _c, ...rest } = l; return { ...rest, raw: part, gap: i === 0 && l.gap, short: true }; });
  });
}

export function groupLines(input: readonly Line[]): RawBlock[] {
  const lines = splitOptionLines(input);
  const norm = lines.map((l) => { const n = normalizeLine(l.clean ?? l.raw); return l.clean !== undefined && l.clean !== l.raw ? { text: n.text, ops: ['marcacao', ...n.ops] } : n; });
  const vocab = vocabulary(norm.map((n) => n.text)); const bare = bareRuns(norm.map((n) => n.text));
  const out: RawBlock[] = []; let open: RawBlock | null = null; let prevShort = false; let afterTitle = false;
  lines.forEach((l, i) => {
    const n = norm[i]!; if (!n.text && !l.cells) { if (l.image) { if (open) open.image = true; else out.push(blank(l)); } return; }
    const level = l.level ?? null; const bold = l.bold ?? false; const zone = l.zone ?? 'body';
    const title = isTitleLine(n.text); const fresh = !open || title || afterTitle || l.gap || l.cells || open.cells || open.zone !== zone || open.level !== level || (open.bold !== bold && (level !== null || prevShort)) || bare.has(i) || opensBlock(n.text) || (zone !== 'body' && open.page !== l.page);
    if (fresh) {
      const text = bare.has(i) ? n.text.replace(P.bareOption, '($1) ') : n.text;
      const b: RawBlock = { kind: l.cells ? 'table' : level !== null ? 'heading' : 'text', raw: l.raw, text, ops: bare.has(i) ? [...n.ops, 'alternativa-sem-pontuacao'] : [...n.ops], page: l.page, level, bold, gap: l.gap, zone };
      if (l.cells) b.cells = l.cells; if (l.image) b.image = true;
      out.push(b); open = b;
    } else {
      const j = joinLines(open!.text, n.text, prevShort && /^[\p{Lu}\d"“(]/u.test(n.text), vocab);
      open!.raw += `\n${l.raw}`; open!.text = j.text; open!.ops = [...new Set([...open!.ops, ...n.ops, ...j.ops])]; open!.bold = open!.bold && bold; if (l.image) open!.image = true;
    }
    prevShort = l.short ?? false; afterTitle = title;
  });
  return out;
}
const blank = (l: Line): RawBlock => ({ kind: 'text', raw: '', text: '', ops: [], page: l.page, level: null, bold: false, gap: true, zone: 'body', image: true });
