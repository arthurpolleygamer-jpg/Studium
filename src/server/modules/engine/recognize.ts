/**
 * Reconhecimento da estrutura e das questões. Só olha padrões cadastrados, estilo, numeração, sequência e contexto.
 * Regra de ouro: na dúvida, AVISA. Nunca supõe gabarito, nunca escolhe a última alternativa, nunca descarta texto em silêncio.
 */
import { compareKey } from './normalize';
import { isAnnulled, P } from './patterns';
import type { BlockType, ElementDraft, Flag, PartType, QuestionContent, RawBlock, Recognition, RecordQuestion, SectionContent, StructBlock } from './types';

const flag = (code: string, message: string): Flag => ({ code, message });
const optionLetter = (t: string): { letter: string; rest: string; upper: boolean } | null => {
  const m = P.option.exec(t); if (!m) return null; const raw = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6]!;
  const code = raw.charCodeAt(0); const l = code >= 0x24b6 && code <= 0x24cf ? String.fromCharCode(code - 0x24b6 + 65) : code >= 0x24d0 ? String.fromCharCode(code - 0x24d0 + 65) : raw.toUpperCase();
  return { letter: l, rest: t.slice(m[0].length), upper: raw !== raw.toLowerCase() || code > 0x2400 };
};
/** Alternativas na mesma linha: "a) 2   b) 4   c) 6   d) 8". Só separa se a sequência estiver completa. */
export function splitInlineOptions(text: string): string[] | null {
  const marks = [...text.matchAll(/(?:^|\s)(?:\(([A-Ea-e])\)|([A-Ea-e])\s?\))\s*/g)]; let want = 65; const at: { s: number; lower: boolean }[] = [];
  for (const m of marks) { const l = (m[1] ?? m[2])!; if (l.toUpperCase() === String.fromCharCode(want)) { at.push({ s: m.index + (/^\s/.test(m[0]) ? 1 : 0), lower: l !== l.toUpperCase() }); want++; } }
  if (at.length < 3 || at.some((a) => a.lower !== at[0]!.lower)) return null;
  const parts = at.map((a, i) => text.slice(a.s, at[i + 1]?.s).trim()); return [text.slice(0, at[0]!.s).trim(), ...parts];
}

interface Run { at: number[]; upper: boolean }
/** Sequências A, B, C… no documento. Uma letra solta ("E. coli", "a) no artigo") não forma sequência e fica como texto. */
function optionRuns(b: readonly RawBlock[], stop: (i: number) => boolean): Run[] {
  const letters = b.map((x) => (x.kind === 'text' && x.zone === 'body' ? optionLetter(x.text) : null)); const runs: Run[] = [];
  for (let i = 0; i < b.length; i++) {
    if (letters[i]?.letter !== 'A') continue;
    const upper = letters[i]!.upper; const at = [i]; let want = 66;
    for (let j = i + 1; j < b.length && j - at[at.length - 1]! <= 8 && want <= 70; j++) {
      if (stop(j)) break; const l = letters[j]; if (!l || l.upper !== upper) continue;
      if (l.letter === String.fromCharCode(want)) { at.push(j); want++; } else if (l.letter === 'A') break;
    }
    if (at.length >= 2) { runs.push({ at, upper }); i = at[at.length - 1]!; }
  }
  return runs;
}

/** "1-A 2-B 3. C": só é gabarito se quase todo o texto for feito de pares número–letra. */
export function parseKeyPairs(text: string): Map<number, string> | null {
  const found = [...text.matchAll(P.keyPair)]; if (!found.length) return null;
  const used = found.reduce((s, m) => s + m[0].replace(/\s/g, '').length, 0); const total = text.replace(/[\s|,;•·]/g, '').length; if (used < total * 0.8) return null;
  const out = new Map<number, string>(); for (const m of found) out.set(Number(m[1]), m[2]!.toUpperCase()); return out;
}
/** Números numa linha e letras na de baixo, na mesma quantidade: "1 2 3" / "B C A". */
export function parseKeyRows(raw: string): Map<number, string> | null {
  const l = raw.split('\n').map((x) => x.trim().split(/[\s|]+/).filter(Boolean)); if (l.length < 2 || l.length % 2) return null; const out = new Map<number, string>();
  for (let i = 0; i < l.length; i += 2) { const n = l[i]!; const k = l[i + 1]!; if (n.length !== k.length || !n.every((x) => /^\d{1,3}\.?$/.test(x)) || !k.every((x) => /^(?:[A-Ea-e]|x|\*|anulada)$/i.test(x))) return null; n.forEach((x, j) => out.set(parseInt(x, 10), k[j]!.toUpperCase())); }
  return out.size ? out : null;
}
function keyTable(cells: string[][]): Map<number, string> | null {
  const out = new Map<number, string>(); const isN = (c: string) => /^\d{1,3}\.?$/.test(c.trim()); const isL = (c: string) => /^(?:[A-Ea-e]|certo|errado|anulada|x|\*)$/i.test(c.trim());
  for (let r = 0; r < cells.length; r++) { // número numa linha e letra logo abaixo
    const a = cells[r]!; const n = cells[r + 1]; if (n) a.forEach((c, k) => { if (isN(c) && n[k] !== undefined && isL(n[k]!)) out.set(parseInt(c, 10), n[k]!.trim().toUpperCase()); });
    for (let k = 0; k + 1 < a.length; k++) if (isN(a[k]!) && isL(a[k + 1]!)) out.set(parseInt(a[k]!, 10), a[k + 1]!.trim().toUpperCase()); // lado a lado
  }
  return out.size >= 2 ? out : null;
}

const isFormula = (t: string): boolean => {
  if (t.length > 160 || !/[=≈≠≤≥∑∫√→⇌]/.test(t)) return false;
  return (t.match(/\p{L}{4,}/gu) ?? []).length <= 1;
};
const headingLevelByNumber = (t: string): number | null => { const m = /^(\d+(?:\.\d+)+)\.?\s+\S/.exec(t); return m ? Math.min(6, m[1]!.split('.').length + 1) : null; };
const cleanHeading = (t: string): string => t.replace(/^(\d+(?:\.\d+)*)\.?\s+(?=\S)/, '').replace(/\s*:$/, '').trim() || t;

/** Uma alternativa com outro rótulo dentro ("… D) 8 metros") é sinal de leitura fora de ordem. */
export const gluedOptions = (q: QuestionContent): boolean => q.kind === 'objective' && q.options.some((o) => /(?:^|\s)[B-E]\)\s/.test(o.text));
/** De C pula para E (ou começa em B): uma alternativa se perdeu na leitura. */
export const missingOption = (q: QuestionContent): boolean => q.kind === 'objective' && q.options.some((o, i) => o.label !== String.fromCharCode(65 + i));
const emptyQuestion = (): QuestionContent => ({ number: null, kind: 'discursive', support: '', statement: '', options: [], correct: null, answer: '', explanation: '', source: '', leftover: '' });
const add = (a: string, b: string): string => (a && b ? `${a}\n${b}` : a || b);

/** Aplica um gabarito achado no documento. Conflito, anulação ou letra inexistente viram aviso, nunca uma escolha. */
function applyKey(q: QuestionContent, flags: Flag[], letter: string, where: string): void {
  const up = letter.toUpperCase();
  if (isAnnulled(letter)) { q.correct = null; flags.push(flag('annulled', `O gabarito (${where}) marca esta questão como anulada.`)); return; }
  if (/^(?:CERT|ERRAD|VERD|FALS)/.test(up)) {
    if (q.options.length === 0) { q.kind = 'judgment'; q.options = [{ label: 'C', text: 'Certo' }, { label: 'E', text: 'Errado' }]; }
    if (q.kind !== 'judgment') { flags.push(flag('key_mismatch', `O gabarito (${where}) diz "${letter}", mas a questão tem alternativas.`)); return; }
  }
  const idx = q.kind === 'judgment' ? (/^[CV]/.test(up) ? 0 : /^[EF]/.test(up) ? 1 : -1) : q.options.findIndex((o) => o.label === up);
  if (idx < 0) { flags.push(flag('key_mismatch', `O gabarito (${where}) indica "${up}", que não existe nas alternativas.`)); return; }
  if (flags.some((f) => ['key_conflict', 'annulled', 'embedded_key'].includes(f.code))) return;
  if (q.correct !== null && q.correct !== idx) { flags.push(flag('key_conflict', `Há dois gabaritos diferentes no documento: ${q.options[q.correct]!.label} e ${up}.`)); q.correct = null; return; }
  q.correct = idx;
}

function fromRecord(r: RecordQuestion): { data: QuestionContent; flags: Flag[] } {
  const q = emptyQuestion(); const flags: Flag[] = [];
  Object.assign(q, { number: r.number, statement: r.statement.trim(), explanation: r.explanation.trim(), source: r.source.trim() });
  q.options = r.options.map((t, i) => ({ label: String.fromCharCode(65 + i), text: t.trim() })); if (q.options.length) q.kind = 'objective';
  const c = r.correct.trim(); if (!c) return { data: q, flags };
  if (/^[1-5]$/.test(c) && q.options.length) flags.push(flag('key_format', `O gabarito veio como número ("${c}"): não dá para saber se a contagem começa em 0 ou 1. Escolha a alternativa.`));
  else if (/^[A-Ea-e]$/.test(c) || /^(?:certo|errado|certa|errada|anulada)$/i.test(c)) applyKey(q, flags, c, 'coluna do arquivo');
  else { const i = q.options.findIndex((o) => compareKey(o.text) === compareKey(c)); if (i >= 0) q.correct = i; else if (q.options.length) flags.push(flag('key_mismatch', `O gabarito "${c.slice(0, 60)}" não corresponde a nenhuma alternativa.`)); else q.answer = c; }
  return { data: q, flags };
}

/** Lê os blocos de UMA questão. `from` é o primeiro bloco dela. */
export function readQuestion(blocks: readonly RawBlock[], from: number, to: number, run: Run | null, types: BlockType[]): { data: QuestionContent; flags: Flag[] } {
  const q = emptyQuestion(); const flags: Flag[] = []; const opts = new Set(run?.at ?? []);
  // rótulos maiúsculos sem sequência completa (A, C, D): entram como alternativas assim mesmo, e o buraco vira aviso que bloqueia
  const upper = (i: number) => { const b = blocks[i]!; const l = b.kind === 'text' && b.zone === 'body' && !b.text.startsWith('A ') ? optionLetter(b.text) : null; return l?.upper ? l.letter : null; };
  if (!run) { const loose: number[] = []; for (let i = from + 1; i <= to; i++) { const l = upper(i); if (l && (!loose.length || l > upper(loose[loose.length - 1]!)!)) loose.push(i); } if (loose.length >= 3) loose.forEach((i) => opts.add(i)); } let mode: 'statement' | 'option' | 'explanation' | 'answer' | 'source' = 'statement'; let boldOption = -1; let image = false;
  const lastOpt = Math.max(-1, ...opts); const keys: [string, string][] = [];
  for (let i = from; i <= to; i++) {
    const b = blocks[i]!; let t = b.text; if (b.image) image = true; if (b.zone !== 'body') continue; if (types[i] === 'heading') continue;
    if (i === from) {
      const m = P.strongQuestion.exec(t) ?? P.weakQuestion.exec(t); types[i] = 'question';
      if (m) { q.number = m[1]!; t = t.slice(m[0].length).trim(); }
      const tag = P.examTag.exec(t); if (tag) { q.source = tag[1]!.trim(); t = t.slice(tag[0].length); }
      const inline = opts.size ? null : splitInlineOptions(t); if (inline) { q.statement = inline[0]!; for (const o of inline.slice(1)) pushOption(o, false); mode = 'option'; continue; }
      q.statement = t; continue;
    }
    if (b.kind === 'table') { types[i] = 'table'; if (mode === 'explanation') q.explanation = add(q.explanation, t); else if (mode === 'statement') q.statement = add(q.statement, t); else q.leftover = add(q.leftover, t); continue; }
    if (opts.has(i)) { types[i] = 'option'; pushOption(t, b.bold); mode = 'option'; continue; }
    const key = P.inlineKey.exec(t);
    if (key) { types[i] = 'answer_key'; keys.push([key[1]!, 'junto da questão']); const rest = (key[2] ?? '').trim(); if (rest) { const ex = P.explanation.exec(rest); q.explanation = add(q.explanation, ex ? (ex[1] ?? '').trim() : rest); } mode = 'explanation'; continue; }
    const ex = P.explanation.exec(t); if (ex) { types[i] = 'explanation'; q.explanation = add(q.explanation, (ex[1] ?? '').trim()); mode = 'explanation'; continue; }
    const an = P.textAnswer.exec(t); if (an) { types[i] = 'answer_key'; q.answer = an[1]!.trim(); mode = 'answer'; continue; }
    const src = P.source.exec(t); if (src && (mode !== 'statement' || lastOpt < 0)) { types[i] = 'source'; q.source = q.source || src[1]!.trim(); mode = 'source'; continue; }
    if (mode === 'statement') {
      const inline = opts.size ? null : splitInlineOptions(t);
      if (inline) { types[i] = 'option'; if (inline[0]) q.statement = add(q.statement, inline[0]); for (const o of inline.slice(1)) pushOption(o, false); mode = 'option'; continue; }
      const tag = !q.statement ? P.examTag.exec(t) : null; if (tag) { q.source = tag[1]!.trim(); t = t.slice(tag[0].length); }
      types[i] = 'question'; q.statement = add(q.statement, t); continue;
    }
    if (mode === 'option' && run?.upper && (upper(i) ?? '') > q.options[q.options.length - 1]!.label) { types[i] = 'option'; pushOption(t, b.bold); continue; }
    if (mode === 'option' && (i < lastOpt || !b.gap)) { types[i] = 'option'; const o = q.options[q.options.length - 1]!; o.text += ` ${t}`; continue; }
    if (mode === 'explanation') { types[i] = 'explanation'; q.explanation = add(q.explanation, t); continue; }
    if (mode === 'answer') { types[i] = 'answer_key'; q.answer = add(q.answer, t); continue; }
    types[i] = 'question'; q.leftover = add(q.leftover, t);
  }
  function pushOption(text: string, bold: boolean): void {
    const o = optionLetter(text)!; let rest = o.rest.trim(); if (P.markedCorrect.test(rest)) { rest = rest.replace(P.markedCorrect, ''); keys.push([o.letter, 'marcado na alternativa']); }
    if (bold) boldOption = boldOption === -1 ? q.options.length : -2; q.options.push({ label: o.letter, text: rest });
  }
  if (q.options.length) q.kind = 'objective';
  else if (P.judgment.test(q.statement)) { q.kind = 'judgment'; q.options = [{ label: 'C', text: 'Certo' }, { label: 'E', text: 'Errado' }]; q.statement = q.statement.replace(P.judgment, '').trim(); }
  for (const [l, w] of keys) applyKey(q, flags, l, w);
  if (P.embeddedKey.test(q.statement) || q.options.some((o) => P.embeddedKey.test(o.text))) { q.correct = null; flags.push(flag('embedded_key', 'Há um gabarito no meio do texto: duas questões podem ter sido lidas juntas. Nenhum gabarito foi associado.')); }
  if (q.correct === null && boldOption >= 0 && !flags.length) flags.push(flag('bold_option', `Só a alternativa ${q.options[boldOption]!.label} está em negrito. Pode ser o gabarito: confirme.`));
  if (gluedOptions(q)) flags.push(flag('glued_options', 'Alternativas parecem coladas umas nas outras (leitura fora de ordem). Separe antes de aprovar.'));
  if ([q.statement, q.support, ...q.options.map((o) => o.text)].some((t) => t.includes('\uFFFD'))) flags.push(flag('unreadable', 'Há caracteres que a fonte do PDF não informa (�). Complete olhando o documento.'));
  if ([q.statement, q.support, ...q.options.map((o) => o.text)].some((t) => P.lostExponent.test(t))) flags.push(flag('lost_exponent', 'Uma unidade veio sem o expoente (ex.: m/s2 em vez de m/s²). O arquivo grava assim; corrija aqui.'));
  if (!q.options.length && blocks.slice(from + 1, to + 1).filter((b) => b.kind === 'text' && b.zone === 'body' && optionLetter(b.text)).length === 1) flags.push(flag('lone_option', 'Só uma alternativa ficou junto desta questão: as outras podem ter ido para outro lugar do documento.'));
  if (missingOption(q)) flags.push(flag('missing_option', 'As letras das alternativas têm um buraco: uma delas pode não ter sido lida. Confira no documento.'));
  if (q.leftover) flags.push(flag('leftover', 'Há texto depois das alternativas que não foi encaixado.'));
  if (image) flags.push(flag('image', 'Esta questão tem uma imagem no documento que não foi trazida.'));
  else if (P.needsImage.test(q.statement)) flags.push(flag('mentions_image', 'O enunciado cita uma figura, gráfico ou mapa. Confira se falta uma imagem.'));
  return { data: q, flags };
}

export function recognize(blocks: readonly RawBlock[], title: string | null): Recognition {
  const n = blocks.length; const types: BlockType[] = blocks.map((b) => (b.zone === 'header' ? 'header' : b.zone === 'footer' ? (P.pageNumber.test(b.text) ? 'page_number' : 'footer') : b.kind === 'table' ? 'table' : b.kind === 'record' ? 'record' : 'paragraph'));
  const body = (i: number) => blocks[i]!.zone === 'body'; const txt = (i: number) => blocks[i]!.text; const isText = (i: number) => body(i) && (blocks[i]!.kind === 'text' || blocks[i]!.kind === 'heading');
  const strong = blocks.map((_, i) => isText(i) && P.strongQuestion.test(txt(i))); const strongDoc = strong.filter(Boolean).length >= 2;
  const level: (number | null)[] = blocks.map((b, i) => {
    if (!isText(i) || strong[i] || P.option.test(b.text)) return null;
    if (b.level !== null) return b.level;
    if (P.exercises.test(b.text) && b.text.length <= 60 && !/[.?!]$/.test(b.text)) return 2; if (P.references.test(b.text) || P.keyHeading.test(b.text)) return 2;
    if (b.text.length > 100 || b.text.includes('\n') || /[.;,?!:]$/.test(b.text)) return null;
    const byNumber = headingLevelByNumber(b.text); if (byNumber) return byNumber;
    return b.bold && b.gap && b.text.length <= 90 && !P.inlineKey.test(b.text) && !P.weakQuestion.test(b.text) && i + 1 < n && !blocks[i + 1]!.bold ? 3 : null;
  });
  // zona de exercícios: do título "Exercícios" até o próximo título do mesmo nível ou acima
  const inExercises: boolean[] = []; let ex: number | null = null;
  for (let i = 0; i < n; i++) { const l = level[i]; if (l != null) { if (P.exercises.test(txt(i))) ex = l; else if (ex !== null && l <= ex) ex = null; } inExercises.push(ex !== null); }

  // ---- gabaritos em bloco no documento
  const keyAt = new Map<number, Map<number, string>>(); const commented = new Map<number, { q: number; text: string }>(); const inKey = blocks.map(() => false);
  for (let i = 0; i < n; i++) {
    const oneLine = isText(i) ? /^(?:gabaritos?|respostas)(?:\s+oficial)?\s*[:\-–—]?\s*(?=\d)([\s\S]+)$/i.exec(txt(i)) : null; const own = oneLine ? parseKeyPairs(oneLine[1]!) : null; if (own && own.size >= 2) { keyAt.set(i, own); inKey[i] = true; types[i] = 'answer_key'; level[i] = null; continue; } // "Gabarito: 1-b, 2-c"
    if (!isText(i) || !P.keyHeading.test(txt(i))) continue;
    inKey[i] = true; types[i] = 'heading'; if (level[i] == null) level[i] = 2; let j = i + 1; let cur: number | null = null; const isCommented = P.commentedKey.test(txt(i)) || /^respostas/i.test(txt(i));
    for (; j < n; j++) {
      if (!body(j)) continue; if (strong[j]) break; if (level[j] != null && !parseKeyPairs(txt(j))) { if (cur === null || level[j]! <= level[i]!) break; }
      const pairs = blocks[j]!.kind === 'table' ? keyTable(blocks[j]!.cells!) ?? parseKeyPairs(txt(j).replace(/\|/g, ' ')) : parseKeyRows(blocks[j]!.raw) ?? parseKeyPairs(txt(j));
      if (pairs) { keyAt.set(j, pairs); inKey[j] = true; types[j] = 'answer_key'; level[j] = null; cur = pairs.size === 1 ? [...pairs.keys()][0]! : null; continue; }
      const m = /^(\d{1,3})\s*[-–—.):]*\s*(?:letra\s+)?([A-Ea-e]|certo|errado|anulada)\s*[-–—.):]+\s*(.+)$/is.exec(txt(j));
      if (m) { keyAt.set(j, new Map([[Number(m[1]), m[2]!.toUpperCase()]])); commented.set(j, { q: Number(m[1]), text: (P.explanation.exec(m[3]!)?.[1] ?? m[3]!).trim() }); inKey[j] = true; types[j] = 'explanation'; level[j] = null; cur = Number(m[1]); continue; }
      if (cur !== null && isCommented && isText(j)) { commented.set(j, { q: cur, text: (P.explanation.exec(txt(j))?.[1] ?? txt(j)).trim() }); inKey[j] = true; types[j] = 'explanation'; continue; }
      break;
    }
  }

  // ---- onde começam as questões
  const runs = optionRuns(blocks, (i) => strong[i]! || inKey[i]! || (level[i] != null && !P.weakQuestion.test(txt(i)))); const starts = new Map<number, Flag[]>();
  for (let i = 0; i < n; i++) if (strong[i] && !inKey[i]) starts.set(i, []);
  if (!strongDoc) {
    const weak = blocks.map((b, i) => (isText(i) && b.level === null && !inKey[i] && !strong[i] ? P.weakQuestion.exec(b.text) : null));
    for (let i = 0; i < n; i++) {
      if (!weak[i]) continue; let end = i + 1; while (end < n && !weak[end] && !strong[end] && !inKey[end] && level[end] == null) end++;
      const run = runs.find((r) => r.at[0]! > i && r.at[0]! < end); const inline = !run && Array.from({ length: end - i }, (_, k) => i + k).some((k) => isText(k) && splitInlineOptions(txt(k)));
      const asks = Array.from({ length: end - i }, (_, k) => i + k).some((k) => body(k) && (/\?\s*$/.test(txt(k)) || P.inlineKey.test(txt(k)) || P.textAnswer.test(txt(k)) || P.judgment.test(txt(k))));
      if (inline || (run && (run.upper || run.at.length >= 4)) || inExercises[i]) { starts.set(i, []); level[i] = null; } else if (asks && (weak.filter(Boolean).length >= 2 || run)) { starts.set(i, [flag('weak_number', 'A numeração parece de questão, mas não é certeza.')]); level[i] = null; }
    }
  }
  // numeração em sequência: se a 1 é questão, a "2." logo adiante também é, mesmo sem alternativas nem "?" (e vice-versa)
  if (!strongDoc) {
    const num = (i: number) => { const m = isText(i) && blocks[i]!.level === null && !inKey[i] ? P.weakQuestion.exec(txt(i)) : null; return m ? Number(m[1]) : null; }; const wall = (x: number, y: number) => { for (let k = x + 1; k < y; k++) if (inKey[k] || (level[k] != null && num(k) === null)) return true; return false; };
    const link = (order: number[], step: 1 | -1) => { let last: number | null = null; for (const i of order) { const v = num(i); if (v === null) continue; if (starts.has(i)) { last = i; continue; } if (last !== null && v === num(last)! + step && !wall(Math.min(i, last), Math.max(i, last))) { starts.set(i, []); level[i] = null; last = i; } } };
    const all = [...blocks.keys()]; link(all, 1); link([...all].reverse(), -1);
  }
  // sequência de alternativas sem número antes: o parágrafo anterior é o enunciado
  for (const r of runs) {
    const prev = [...starts.keys()].filter((s) => s < r.at[0]!).sort((a, b) => b - a)[0]; const between = (a: number, b: number) => level.slice(a, b).some((l) => l != null);
    const taken = prev !== undefined && !between(prev + 1, r.at[0]!) && !runs.some((o) => o !== r && o.at[0]! > prev && o.at[0]! < r.at[0]!); if (taken) continue;
    let s = r.at[0]! - 1; while (s >= 0 && !body(s)) s--; if (s < 0 || !isText(s) || level[s] != null || inKey[s] || runs.some((o) => o.at.includes(s))) continue;
    if ((r.upper && r.at.length >= 4) || (r.at.length >= 4 && /[?:]$/.test(txt(s)) && !r.at.some((a) => /;$/.test(txt(a))))) starts.set(s, [flag('no_number', 'Questão sem número: confira onde o enunciado começa.')]);
  }

  // ---- texto de apoio para várias questões
  const shared: { at: number; to: number; first: number; last: number; text: string }[] = []; const startList = [...starts.keys()].sort((a, b) => a - b);
  for (let i = 0; i < n; i++) {
    const m = isText(i) && !starts.has(i) && !inKey[i] ? P.sharedText.exec(txt(i)) : null; if (!m) continue;
    const next = startList.find((s) => s > i); if (next === undefined) continue; level[i] = null;
    const parts: string[] = []; for (let k = i; k < next; k++) if (body(k)) { types[k] = 'shared_text'; level[k] = null; if (k > i || txt(k).length > m[0].length + 40) parts.push(txt(k)); }
    shared.push({ at: i, to: next - 1, first: Number(m[1]), last: Number(m[2]), text: parts.join('\n') });
  }

  // ---- títulos: caminho de cada bloco e bloco pai
  const parent: (number | null)[] = []; const path: string[][] = []; const stack: { i: number; level: number }[] = [];
  for (let i = 0; i < n; i++) {
    const l = level[i]; if (l != null && !starts.has(i)) { types[i] = 'heading'; while (stack.length && stack[stack.length - 1]!.level >= l) stack.pop(); parent.push(stack[stack.length - 1]?.i ?? null); stack.push({ i, level: l }); } else parent.push(stack[stack.length - 1]?.i ?? null);
    path.push(stack.map((s) => cleanHeading(txt(s.i))));
  }

  // ---- questões
  const elements: ElementDraft[] = []; const used = blocks.map((_, i) => inKey[i]! || types[i] === 'shared_text');
  startList.forEach((s, k) => {
    let end = startList[k + 1] ?? n; for (let i = s + 1; i < end; i++) if (types[i] === 'heading' || inKey[i] || types[i] === 'shared_text') { end = i; break; }
    let to = end - 1; while (to > s && !body(to)) to--;
    const mine = runs.filter((r) => r.at[0]! > s && r.at[r.at.length - 1]! <= to); let run = mine[mine.length - 1] ?? null; const flags = [...starts.get(s)!];
    if (run && !run.upper && run.at.length < 4) { // a) b) minúsculos e poucos: costumam ser subitens de questão discursiva
      if (run.at.length === 2 || !blocks.slice(run.at[0]!, to + 1).some((b) => P.inlineKey.test(b.text))) { flags.push(flag('subitems', 'Os itens a), b)… foram lidos como subitens do enunciado. Se forem alternativas, corrija.')); run = null; }
    }
    const r = readQuestion(blocks, s, to, run, types); for (let i = s; i <= to; i++) { used[i] = true; if (i > s && body(i)) parent[i] = s; }
    if (run && mine.length > 1) flags.push(flag('two_runs', 'Há mais de uma sequência de alternativas aqui: pode haver duas questões juntas. Use "Separar".'));
    const num = r.data.number === null ? null : Number(r.data.number); const sup = shared.find((x) => num !== null && x.to < s && num >= x.first && num <= x.last && s - x.to < 400); if (sup) r.data.support = sup.text;
    if (r.data.kind === 'judgment' || r.data.options.length) { /* ok */ } else if (P.judgmentCommand.test(`${r.data.support} ${r.data.statement}`)) flags.push(flag('maybe_judgment', 'O enunciado pede para julgar: pode ser questão de certo ou errado.'));
    elements.push({ kind: 'question', first: s, last: to, page: blocks[s]!.page, path: path[s]!, flags: [...flags, ...r.flags], data: r.data });
  });
  blocks.forEach((b, i) => { if (b.record) { const r = fromRecord(b.record); used[i] = true; elements.push({ kind: 'question', first: i, last: i, page: null, path: [], flags: r.flags, data: r.data }); } });

  // ---- liga o gabarito em bloco às questões que vieram ANTES dele e depois do gabarito anterior
  const docFlags: Flag[] = []; const qs = elements.filter((e) => e.kind === 'question'); const keyBlocks = [...keyAt.keys()].sort((a, b) => a - b); const groups: number[][] = [];
  for (const k of keyBlocks) { const g = groups[groups.length - 1]; const lastK = g?.[g.length - 1]; if (g && !startList.some((s) => s > lastK! && s < k)) g.push(k); else groups.push([k]); }
  let floor = -1; const orphans: number[] = [];
  for (const g of groups) {
    const scope = qs.filter((q) => q.first > floor && q.first < g[0]!); const pool = scope.length ? scope : qs;
    for (const k of g) for (const [num, l] of keyAt.get(k)!) {
      const hit = pool.filter((q) => q.data.number !== null && Number(q.data.number) === num);
      if (hit.length === 1) applyKey(hit[0]!.data as QuestionContent, hit[0]!.flags, l, 'tabela do documento'); else if (!hit.length) orphans.push(num);
      else for (const q of hit) if (!q.flags.some((f) => f.code === 'ambiguous_key')) q.flags.push(flag('ambiguous_key', `Há ${hit.length} questões com o número ${num}: o gabarito não foi associado a nenhuma.`));
    }
    for (const k of blocks.keys()) { const c = commented.get(k); if (!c || k < g[0]! || k > g[g.length - 1]! + 200) continue; const hit = pool.filter((q) => q.data.number !== null && Number(q.data.number) === c.q); if (hit.length === 1) { const d = hit[0]!.data as QuestionContent; if (!d.explanation.includes(c.text)) d.explanation = add(d.explanation, c.text); } }
    floor = g[g.length - 1]!;
  }
  if (orphans.length) docFlags.push(flag('orphan_key', `O gabarito cita questões que não foram encontradas: ${[...new Set(orphans)].slice(0, 30).join(', ')}.`));

  // ---- trechos de conteúdo: o que sobrou, por título
  const sections = new Map<string, { first: number; last: number; heading: number | null; parts: SectionContent['parts']; image: boolean }>();
  for (let i = 0; i < n; i++) {
    if (used[i] || !body(i) || types[i] === 'heading') continue; const b = blocks[i]!; const h = parent[i] ?? null; const ht = h === null ? '' : txt(h);
    const inRefs = h !== null && P.references.test(ht); let type: PartType = 'paragraph';
    if (b.kind === 'table') type = 'table'; else if (inRefs || P.referenceLine.test(b.text)) type = 'reference'; else if (isFormula(b.text)) type = 'formula'; else if (P.note.test(b.text)) type = 'note';
    else if (P.example.test(b.text) || P.exampleHeading.test(ht)) type = 'example'; else if (P.definition.test(b.text) || (P.definitionHeading.test(ht) && !sections.has(String(h)))) type = 'definition'; else if (P.listItem.test(b.text)) type = 'list_item';
    types[i] = type; const k = String(h); const s = sections.get(k) ?? sections.set(k, { first: h ?? i, last: i, heading: h, parts: [], image: false }).get(k)!;
    s.last = i; s.parts.push({ type, text: b.text }); if (b.image) s.image = true;
  }
  for (const s of sections.values()) {
    const text = s.parts.map((p) => p.text).join(' '); if (text.length < 40 && s.parts.every((p) => p.type === 'paragraph')) continue;
    const p = s.heading === null ? [] : path[s.heading]!; const flags: Flag[] = []; if (s.heading === null) flags.push(flag('no_title', 'Trecho sem título no documento: escreva um.')); if (s.image) flags.push(flag('image', 'Este trecho tem uma imagem no documento que não foi trazida.'));
    if (text.length > 12_000) flags.push(flag('too_long', 'Trecho muito longo para uma aula só: considere separar.'));
    elements.push({ kind: 'section', first: s.first, last: s.last, page: blocks[s.first]!.page, path: p, flags, data: { title: s.heading === null ? title ?? '' : cleanHeading(txt(s.heading)), path: p.slice(0, -1), parts: s.parts } });
  }
  elements.sort((a, b) => a.first - b.first || a.last - b.last);
  return { blocks: blocks.map((b, i) => ({ ...b, type: types[i]!, parent: parent[i] ?? null })) as StructBlock[], elements, flags: docFlags };
}

/** Relê um intervalo como UMA questão (usado por separar, unir e "tratar como questão"). */
export function recognizeSpan(blocks: readonly RawBlock[]): { data: QuestionContent; flags: Flag[] } {
  const rec = blocks.length === 1 ? blocks[0]!.record : undefined; if (rec) return fromRecord(rec);
  const runs = optionRuns(blocks, () => false); const run = runs[runs.length - 1] ?? null; return readQuestion(blocks, 0, blocks.length - 1, run, blocks.map(() => 'question'));
}
