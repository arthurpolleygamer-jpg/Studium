import { useEffect, useRef } from 'react';
import { renderMarkdownInto } from './render-markdown';

function ensureKatexCss(): void {
  if (document.querySelector('link[data-katex-css]')) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/katex/katex.min.css'; l.setAttribute('data-katex-css', '1'); document.head.appendChild(l);
}
/** Renderiza Markdown (com fórmulas) de forma segura. Ver markdown.ts. */
export function Markdown({ source, className, inline = false, breaks = false }: { source: string; className?: string; inline?: boolean; breaks?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) { ensureKatexCss(); renderMarkdownInto(ref.current, source, { inline, breaks }); } }, [source, inline, breaks]);
  if (inline) return <span ref={ref} className="md-inline" />;
  return <div ref={ref} className={`md ${className ?? ''}`} />;
}
