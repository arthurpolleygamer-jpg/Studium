import { ApiError } from './api';

/** Envia um áudio de aula (MP3, M4A, OGG ou WAV). */
export async function uploadAudio(file: File, title: string): Promise<{ id: number }> {
  if (!title.trim()) throw new ApiError(400, 'title_required', 'Dê um título ao áudio antes de enviar.');
  const res = await fetch('/api/admin/audio', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type || 'audio/mpeg', 'X-Title': encodeURIComponent(title.trim()) }, body: file }); const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? 'Falha no envio do áudio.'); return { id: json.audio.id };
}
/** Envia uma imagem de conteúdo (o servidor confere o formato pelo conteúdo, não pelo nome). O texto alternativo é obrigatório. */
export async function uploadImage(file: File, alt: string): Promise<{ id: number; alt: string }> {
  if (!alt.trim()) throw new ApiError(400, 'alt_required', 'Escreva o texto alternativo da imagem (descrição para quem não enxerga) antes de enviar.');
  const res = await fetch('/api/admin/media', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Alt-Text': encodeURIComponent(alt.trim()) }, body: file });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? 'Falha no envio da imagem.');
  return { id: json.media.id, alt: json.media.alt };
}
