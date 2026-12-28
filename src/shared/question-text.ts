/** Texto de questão: Markdown com fórmulas ($x^2$) e, opcionalmente, o lugar da imagem marcado por uma linha "[imagem]". */
const MARK = /^[ \t]*\[imagem\][ \t]*$/gim;
export const countImageMarks = (t: string): number => (t.match(MARK) ?? []).length;

/** Antes e depois da imagem. Sem a marca, a imagem vem depois de todo o texto. */
export function splitAtImage(t: string): { before: string; after: string } {
  const m = new RegExp(MARK.source, 'im').exec(t);
  return m ? { before: t.slice(0, m.index).trim(), after: t.slice(m.index + m[0].length).trim() } : { before: t.trim(), after: '' };
}
/** Há algo a formatar? Texto comum (a maioria) é mostrado direto, sem baixar o renderizador de fórmulas. */
export const hasMarkup = (t: string): boolean => /[*_`$|[\]\\~<>&#]|^\s*(?:[-+]|\d+[.)])\s|\n/m.test(t.replace(/(?:R|US)\$/g, '')); // "R$ 40" é dinheiro, não fórmula

/** Alternativas por questão: 4 ou 5 (o ENEM usa 5). */
export const MIN_OPTIONS = 4;
export const MAX_OPTIONS = 5;
export const OPTION_LETTERS = 'ABCDE';
