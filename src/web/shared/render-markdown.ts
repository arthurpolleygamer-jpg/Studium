/**
 * Markdown → HTML SEGURO (aulas). Camadas, todas obrigatórias:
 *  1. markdown-it com `html: false`: HTML cru digitado vira texto, não tag.
 *  2. DOMPurify com lista fechada de tags/atributos e só links http(s)/mailto/âncora (sem imagens: imagem é bloco próprio).
 *  3. Fórmulas ($..$ e $$..$$) viram <span data-tex> que sobrevive à sanitização e só DEPOIS o KaTeX
 *     (trust:false: sem \href, \url, \includegraphics) escreve dentro desses spans.
 * Nunca use innerHTML com a saída de markdownToSafeHtml sem passar por `renderMarkdownInto`.
 */
import DOMPurify from 'dompurify';
import katex from 'katex';
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: false, breaks: false });
const esc = md.utils.escapeHtml;

// $...$ inline: sem espaço logo após o "$" de abertura nem antes do de fechamento, e fechamento não seguido de dígito
// (assim "R$ 5 e R$ 10" continua texto).
md.inline.ruler.before('escape', 'math_inline', (state, silent) => {
  const src = state.src; const start = state.pos;
  if (src[start] !== '$') return false;
  if (start > 0 && /[RS]/.test(src[start - 1] ?? '')) return false; // R$ e US$ são dinheiro
  const display = src[start + 1] === '$';
  const open = display ? 2 : 1;
  const next = src[start + open];
  if (next === undefined || /\s/.test(next)) return false;
  let end = start + open;
  while (end < state.posMax) {
    if (src[end] === '\\') { end += 2; continue; }
    if (src[end] === '$' && (!display || src[end + 1] === '$')) break;
    end++;
  }
  if (end >= state.posMax || src[end] !== '$') return false;
  if (/\s/.test(src[end - 1] ?? ' ') || (!display && /\d/.test(src[end + 1] ?? ''))) return false;
  const tex = src.slice(start + open, end);
  if (!tex || tex.length > 500) return false;
  if (!silent) { const t = state.push('math_inline', 'span', 0); t.content = tex; t.markup = display ? '$$' : '$'; }
  state.pos = end + open;
  return true;
});

// $$ ... $$ em bloco (linhas próprias ou numa só linha).
md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
  const first = state.src.slice((state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0), state.eMarks[startLine]);
  if (!first.startsWith('$$') || (state.sCount[startLine] ?? 0) - state.blkIndent >= 4) return false;
  const oneLine = first.length > 4 && first.endsWith('$$') ? first.slice(2, -2) : null;
  let content: string; let last = startLine;
  if (oneLine !== null) content = oneLine;
  else {
    const parts = [first.slice(2)]; let found = false;
    for (let l = startLine + 1; l < endLine; l++) {
      const line = state.src.slice((state.bMarks[l] ?? 0) + (state.tShift[l] ?? 0), state.eMarks[l]);
      if (line.trimEnd().endsWith('$$')) { parts.push(line.trimEnd().slice(0, -2)); last = l; found = true; break; }
      parts.push(line);
    }
    if (!found) return false;
    content = parts.join('\n');
  }
  content = content.trim();
  if (!content || content.length > 2000) return false;
  if (silent) return true;
  const t = state.push('math_block', 'div', 0); t.content = content; t.block = true; t.markup = '$$';
  state.line = last + 1;
  return true;
});
md.renderer.rules['math_inline'] = (tokens, i) => `<span class="math" data-display="${tokens[i]!.markup === '$$' ? 1 : 0}" data-tex="${esc(tokens[i]!.content)}"></span>`;
md.renderer.rules['math_block'] = (tokens, i) => `<div class="math" data-display="1" data-tex="${esc(tokens[i]!.content)}"></div>\n`;

const PURIFY = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'a', 'span', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
  ALLOWED_ATTR: ['href', 'title', 'class', 'start'],
  ADD_ATTR: ['data-tex', 'data-display'],
  ADD_URI_SAFE_ATTR: ['data-tex', 'data-display'], // senão o DOMPurify valida o TeX como se fosse URL e o remove
  ALLOW_DATA_ATTR: false,
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#)/i,
  RETURN_TRUSTED_TYPE: false,
};
let hooked = false;
function ensureHook(): void {
  if (hooked) return; hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node: Element) => {
    if (node.tagName === 'A') { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer nofollow'); }
    // "class" só é legítimo nos nossos marcadores de fórmula; qualquer outro uso é removido.
    if (node.hasAttribute('class') && !(node.getAttribute('class') === 'math' && node.hasAttribute('data-tex'))) node.removeAttribute('class');
    if (node.hasAttribute('data-tex') && node.getAttribute('class') !== 'math') node.removeAttribute('data-tex');
  });
}

export interface RenderOptions {
  /** Uma linha só, sem blocos nem links (alternativa dentro de um botão). */
  inline?: boolean;
  /** Quebra de linha simples vira quebra na tela (texto de questão). */
  breaks?: boolean;
}
/** HTML já sanitizado (fórmulas ainda como <span data-tex> vazios). */
export function markdownToSafeHtml(src: string, opts: RenderOptions = {}): string {
  ensureHook();
  md.set({ breaks: opts.breaks === true });
  const text = src.slice(0, 20_000);
  return String(DOMPurify.sanitize(opts.inline ? md.renderInline(text) : md.render(text), opts.inline ? { ...PURIFY, FORBID_TAGS: ['a', 'div'] } : PURIFY));
}

/** Escreve o Markdown renderizado e seguro dentro de `el` e desenha as fórmulas. */
export function renderMarkdownInto(el: HTMLElement, src: string, opts: RenderOptions = {}): void {
  el.innerHTML = markdownToSafeHtml(src, opts);
  for (const m of Array.from(el.querySelectorAll<HTMLElement>('.math[data-tex]'))) {
    try {
      katex.render(m.getAttribute('data-tex') ?? '', m, { displayMode: m.getAttribute('data-display') === '1', throwOnError: false, trust: false, maxSize: 20, maxExpand: 200, output: 'htmlAndMathml' });
    } catch { m.textContent = m.getAttribute('data-tex') ?? ''; }
  }
}
