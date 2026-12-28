import { useEffect, useRef, useState, type ReactNode } from 'react';
import { hasMarkup, splitAtImage } from '../../shared/question-text';
import type { Markdown as Md } from '../shared/Markdown';

/**
 * Texto com formatação e fórmulas (o mesmo renderizador seguro do painel), baixado só quando há algo a formatar.
 * `inline`: sem blocos nem links, para caber num botão. `breaks`: quebra de linha simples aparece como quebra.
 */
export function RichText({ source, inline = false, breaks = false }: { source: string; inline?: boolean; breaks?: boolean }) {
  const rich = hasMarkup(source);
  const [C, setC] = useState<{ Markdown: typeof Md } | null>(null); const [failed, setFailed] = useState(false);
  useEffect(() => { if (!rich) return; let live = true; import('../shared/Markdown').then((m) => { if (live) setC(m); }, () => { if (live) setFailed(true); }); return () => { live = false; }; }, [rich]);
  if (!rich) return inline ? <span>{source}</span> : <div className="md"><p>{source}</p></div>;
  if (failed) return inline ? <span>{source}</span> : <div className="md plain-text">{source}</div>; // sem o renderizador, o texto continua legível
  if (!C) return inline ? <span className="muted loading">…</span> : <p className="muted loading" role="status">Carregando…</p>;
  return <C.Markdown source={source} inline={inline} breaks={breaks} />;
}

/** Imagem da questão: fundo claro (gráficos costumam ter traço preto sobre transparente) e ampliação em tela cheia. */
export function QuestionImage({ image }: { image: { url: string; alt: string } }) {
  const dlg = useRef<{ showModal(): void; close(): void } | null>(null); const [failed, setFailed] = useState(false);
  if (failed) return <p className="banner banner-info" role="status">A imagem não carregou. Descrição: {image.alt}</p>;
  return (
    <figure className="q-image">
      <img src={image.url} alt={image.alt} onError={() => setFailed(true)} />
      <button type="button" className="q-zoom small" onClick={() => dlg.current?.showModal()}>Ampliar imagem</button>
      <dialog ref={dlg} className="zoom" aria-label="Imagem ampliada"><div className="zoom-scroll" tabIndex={0} role="group" aria-label="Role para ver a imagem inteira"><img src={image.url} alt={image.alt} /></div>
        <button type="button" className="btn btn-primary" onClick={() => dlg.current?.close()}>Fechar</button></dialog>
    </figure>
  );
}

/**
 * Enunciado. Texto curto e simples é o próprio título da tela; com imagem, tabela ou texto longo, o título vira
 * "Questão N" (só para leitor de tela) e o enunciado, um bloco em tamanho de leitura.
 */
export function QuestionPrompt({ prompt, image, level, label, focusRef }: { prompt: string; image: { url: string; alt: string } | null; level: 1 | 2; label: string; focusRef: { current: HTMLElement | null } }) {
  const H = level === 1 ? 'h1' : 'h2'; const { before, after } = splitAtImage(prompt);
  if (!image && !hasMarkup(prompt) && prompt.length <= 220) return <H className="q-prompt" ref={focusRef} tabIndex={-1}>{prompt}</H>;
  const part = (t: string): ReactNode => (t ? <RichText source={t} breaks /> : null);
  return <><H className="sr-only">{label}</H><div className="q-prompt reading" ref={focusRef} tabIndex={-1}>{part(before)}{image ? <QuestionImage image={image} /> : null}{part(after)}</div></>;
}

/** Enunciado fora da prova (lista de erros, gabarito): só o texto e a imagem, no lugar certo. */
export function QuestionText({ prompt, image }: { prompt: string; image: { url: string; alt: string } | null }) {
  const { before, after } = splitAtImage(prompt);
  return <div className="q-text">{before ? <RichText source={before} breaks /> : null}{image ? <QuestionImage image={image} /> : null}{after ? <RichText source={after} breaks /> : null}</div>;
}
