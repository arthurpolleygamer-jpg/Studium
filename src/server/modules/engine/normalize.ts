/**
 * Normalização SEM perda: o texto bruto continua no bloco; aqui só nasce a versão de leitura, com a lista do que foi feito.
 * Fórmulas: usa-se NFC, nunca NFKC (que transformaria x² em x2 e ½ em 1⁄2).
 */
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u2060\uFEFF\uFFFC]/g;
const LIGATURES: Record<string, string> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };

export interface Norm { text: string; ops: string[] }
export function normalizeLine(raw: string): Norm {
  const ops: string[] = []; let t = raw;
  const step = (op: string, next: string) => { if (next !== t) { ops.push(op); t = next; } };
  step('caracteres', t.normalize('NFC'));
  step('caracteres-invisiveis', t.replace(/\u00AD/g, '').replace(INVISIBLE, ''));
  step('ligaduras', t.replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c] ?? c));
  step('espacos', t.replace(/[^\S\n]+/g, ' ').trim());
  return { text: t, ops: [...new Set(ops)] };
}

/** Palavras do documento, para decidir se "guarda-⏎chuva" perde ou mantém o hífen pelo que o próprio texto usa. */
export function vocabulary(texts: readonly string[]): Set<string> {
  const v = new Set<string>();
  for (const t of texts) for (const w of t.toLocaleLowerCase('pt-BR').match(/\p{L}+(?:-\p{L}+)*/gu) ?? []) v.add(w);
  return v;
}

/** Junta duas linhas do mesmo parágrafo. */
export function joinLines(a: string, b: string, keepBreak: boolean, vocab: ReadonlySet<string>): Norm {
  const h = /(\p{L}{2,})-$/u.exec(a); const n = /^(\p{Ll}+)/u.exec(b);
  if (h && n) {
    const l = h[1]!.toLocaleLowerCase('pt-BR'); const r = n[1]!;
    if (vocab.has(`${l}-${r}`) && !vocab.has(l + r)) return { text: a + b, ops: ['quebra-de-linha'] };
    return { text: a.slice(0, -1) + b, ops: [vocab.has(l + r) ? 'hifen-de-quebra' : 'hifen-de-quebra-sem-confirmacao'] };
  }
  return { text: a + (keepBreak ? '\n' : ' ') + b, ops: ['quebra-de-linha'] };
}

/** Chave de comparação: sem acento, caixa, pontuação ou espaço. NÚMEROS ficam: "2%" e "3%" são questões diferentes. */
export const compareKey = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}²³¹⁰⁴-⁹₀-₉%+=<>√π]+/gu, ' ').trim();
