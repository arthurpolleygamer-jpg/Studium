/** Imagens do conteúdo: validadas pelo CONTEÚDO (assinatura), nunca pelo nome ou pelo tipo declarado. */
import { createHash } from 'node:crypto';
import type { Db } from '../../db/connection';
import { HttpError, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Actor } from './revisions';

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024;
export type MediaMime = 'image/png' | 'image/jpeg' | 'image/webp';

export function sniffMime(b: Uint8Array): MediaMime | null {
  const eq = (off: number, sig: number[]) => sig.every((v, i) => b[off + i] === v);
  if (b.length >= 8 && eq(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (b.length >= 4 && eq(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // WebP: "RIFF" ???? "WEBP"
  if (b.length >= 12 && eq(0, [0x52, 0x49, 0x46, 0x46]) && eq(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  return null; // inclui SVG (texto com script embutido), GIF, HTML, PDF...
}

export interface MediaInfo { id: number; mime: MediaMime; size: number; alt: string; sha256: string }

export function storeMedia(db: Db, actor: Actor, input: { bytes: Uint8Array; alt: string }): MediaInfo {
  if (!can(actor.role, 'content:draft')) throw forbidden('Você não tem permissão para enviar imagens.');
  const alt = input.alt.trim();
  if (alt.length < 1 || alt.length > 200) throw new HttpError(400, 'alt_required', 'Descreva a imagem (texto alternativo de 1 a 200 caracteres).');
  if (input.bytes.length === 0) throw new HttpError(400, 'empty_file', 'Arquivo vazio.');
  if (input.bytes.length > MAX_MEDIA_BYTES) throw new HttpError(413, 'media_too_large', 'A imagem excede 2 MB.');
  const mime = sniffMime(input.bytes);
  if (!mime) throw new HttpError(415, 'unsupported_media', 'Formato não suportado. Use PNG, JPEG ou WebP.');
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const existing = db.prepare('SELECT id, mime, size, alt, sha256 FROM media WHERE sha256 = ?').get(sha256) as MediaInfo | undefined;
  if (existing) return { ...existing }; // mesma imagem: reaproveita (sem duplicar)
  const id = Number(
    db.prepare('INSERT INTO media (sha256, mime, size, data, alt, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sha256, mime, input.bytes.length, input.bytes, alt, actor.id).lastInsertRowid,
  );
  recordAudit(db, { actor, action: 'media.upload', targetType: 'media', targetId: id, detail: { mime, size: input.bytes.length } });
  return { id, mime, size: input.bytes.length, alt, sha256 };
}

export function getMedia(db: Db, id: number): { mime: MediaMime; data: Uint8Array; sha256: string; alt: string } {
  const r = db.prepare('SELECT mime, data, sha256, alt FROM media WHERE id = ?').get(id) as
    | { mime: MediaMime; data: Uint8Array; sha256: string; alt: string }
    | undefined;
  if (!r) throw notFound('Imagem não encontrada.');
  return r;
}

/** O aluno só pode ver imagens usadas em lição PUBLICADA (bloco) ou em questão PUBLICADA de lição publicada; a equipe vê qualquer uma. */
export function mediaVisibleToStudents(db: Db, mediaId: number): boolean {
  return !!db
    .prepare(
      `SELECT 1 FROM lesson_blocks b JOIN lessons l ON l.id = b.lesson_id WHERE b.media_id = ? AND l.status = 'published'
       UNION ALL
       SELECT 1 FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.media_id = ? AND q.status = 'published' AND l.status = 'published' LIMIT 1`,
    )
    .get(mediaId, mediaId);
}
