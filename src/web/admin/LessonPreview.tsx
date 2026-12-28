import { Markdown } from '../shared/Markdown';

export interface PreviewBlock { kind: string; body?: string; mediaId?: number | null; /** caminho dentro do pacote */ image?: string; alt?: string }
const NAME: Record<string, string> = { text: 'Texto', example: 'Exemplo', callout: 'Destaque', image: 'Imagem' };
/** A aula em blocos, para conferência no painel. Usado na revisão e na prévia de pacotes. */
export function LessonPreview({ title, summary, blocks, imageSrc }: { title: string; summary: string; blocks: PreviewBlock[]; imageSrc?: (path: string) => string }) {
  return <><h2 className="panel-title">{title}</h2><p>{summary}</p>{blocks.map((b, i) => { const src = b.mediaId ? `/api/media/${b.mediaId}` : b.image && imageSrc ? imageSrc(b.image) : null; return (
    <div key={i} className={`block block-kind-${b.kind}`}><span className="tag">{NAME[b.kind] ?? b.kind}</span>{b.kind === 'image' && src ? <img className="thumb" src={src} alt={b.alt ?? ''} /> : null}<Markdown source={String(b.body ?? '')} /></div>); })}</>;
}
