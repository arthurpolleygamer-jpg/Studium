import type { Scene } from '../../shared/scene';
import { Markdown } from '../shared/Markdown';
import { AudioBlock, ScenePlayer } from '../shared/ScenePlayer';

export interface PreviewBlock { kind: string; body?: string; mediaId?: number | null; /** caminho dentro do pacote */ image?: string; alt?: string; /** CMS: AudioData ou Scene */ data?: unknown; /** pacote: áudio e cena apontam caminhos */ title?: string; audio?: string | null; scene?: Scene<string> }
/** Animação ou áudio, vindos do CMS (números) ou do pacote (caminhos). */
export function MediaPreview({ b, fileSrc }: { b: PreviewBlock; fileSrc?: ((path: string) => string) | undefined }) {
  const url = (a: unknown) => (typeof a === 'string' ? (fileSrc?.(a) ?? '') : `/api/audio/${String(a)}`); const d = b.data as { title?: string; audioId?: number | null; steps?: unknown } | undefined;
  if (b.kind === 'animation') { const s = (b.scene ?? d) as Scene | undefined; return s?.steps ? <ScenePlayer scene={s} description={b.body ?? ''} audioUrl={url} /> : null; }
  const a = b.data ? d!.audioId : b.audio; return <AudioBlock title={b.title ?? d?.title ?? ''} url={a === null || a === undefined ? null : url(a)} body={b.body ?? ''} />;
}
const NAME: Record<string, string> = { text: 'Texto', example: 'Exemplo', callout: 'Destaque', image: 'Imagem', audio: 'Áudio', animation: 'Animação' };
/** A aula em blocos, para conferência no painel. Usado na revisão e na prévia de pacotes. */
export function LessonPreview({ title, summary, blocks, imageSrc }: { title: string; summary: string; blocks: PreviewBlock[]; imageSrc?: (path: string) => string }) {
  return <><h2 className="panel-title">{title}</h2><p>{summary}</p>{blocks.map((b, i) => { const src = b.mediaId ? `/api/media/${b.mediaId}` : b.image && imageSrc ? imageSrc(b.image) : null; return (
    <div key={i} className={`block block-kind-${b.kind}`}><span className="tag">{NAME[b.kind] ?? b.kind}</span>{b.kind === 'image' && src ? <img className="thumb" src={src} alt={b.alt ?? ''} /> : null}{b.kind === 'audio' || b.kind === 'animation' ? <MediaPreview b={b} fileSrc={imageSrc} /> : <Markdown source={String(b.body ?? '')} />}{b.kind === 'animation' ? <p className="muted small">Descrição para quem não vê: {b.body}</p> : null}</div>); })}</>;
}
