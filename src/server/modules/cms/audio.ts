/** Áudio das aulas: conferido pelo CONTEÚDO, guardado uma vez só, entregue em partes (o iPhone só toca assim). */
import { createHash } from 'node:crypto';
import type { Db } from '../../db/connection';
import { HttpError, forbidden, notFound } from '../../http/errors';
import type { Reply } from '../../http/router';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Actor } from './revisions';

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; export type AudioMime = 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/wav'; export const AUDIO_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/wav', 'audio/x-wav'] as const;
export function sniffAudio(b: Uint8Array): AudioMime | null {
  const s = (o: number, t: string) => b.length >= o + t.length && [...t].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (s(0, 'ID3') || (b.length > 4 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x06) === 0x02 && (b[2]! & 0xf0) !== 0xf0)) return 'audio/mpeg'; if (s(4, 'ftypM4A') || s(4, 'ftypmp42') || s(4, 'ftypisom') || s(4, 'ftypdash')) return 'audio/mp4'; if (s(0, 'OggS')) return 'audio/ogg'; if (s(0, 'RIFF') && s(8, 'WAVE')) return 'audio/wav'; return null;
}
export function storeAudio(db: Db, actor: Actor, input: { bytes: Uint8Array; title: string }): { id: number; mime: AudioMime; size: number } {
  if (!can(actor.role, 'content:draft')) throw forbidden('Você não tem permissão para enviar áudios.'); const title = input.title.trim().slice(0, 200); if (!title) throw new HttpError(400, 'title_required', 'Dê um título ao áudio.');
  if (!input.bytes.length) throw new HttpError(400, 'empty_file', 'Arquivo vazio.'); if (input.bytes.length > MAX_AUDIO_BYTES) throw new HttpError(413, 'audio_too_large', 'O áudio passa de 10 MB.'); const mime = sniffAudio(input.bytes); if (!mime) throw new HttpError(415, 'unsupported_audio', 'Formato não suportado. Use MP3, M4A, OGG ou WAV.');
  const sha256 = createHash('sha256').update(input.bytes).digest('hex'); const old = db.prepare('SELECT id, mime, size FROM audio_files WHERE sha256 = ?').get(sha256) as { id: number; mime: AudioMime; size: number } | undefined; if (old) return { ...old };
  const id = Number(db.prepare('INSERT INTO audio_files (sha256, mime, size, data, title, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(sha256, mime, input.bytes.length, input.bytes, title, actor.id, new Date().toISOString()).lastInsertRowid);
  recordAudit(db, { actor, action: 'audio.upload', targetType: 'audio', targetId: id, detail: { mime, size: input.bytes.length } }); return { id, mime, size: input.bytes.length };
}
const audible = (db: Db, id: number): boolean => db.prepare("SELECT 1 FROM lesson_audio a JOIN lessons l ON l.id = a.lesson_id WHERE a.audio_id = ? AND l.status = 'published' LIMIT 1").get(id) !== undefined;
export function audioReply(db: Db, staff: boolean, id: number, range: string | undefined): Reply {
  const r = db.prepare('SELECT mime, data, sha256 FROM audio_files WHERE id = ?').get(id) as { mime: string; data: Uint8Array; sha256: string } | undefined; if (!r || (!staff && !audible(db, id))) throw notFound('Áudio não encontrado.');
  return rangeReply(r.data, { 'Content-Type': r.mime, ETag: `"${r.sha256}"`, 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' }, range);
}
/** Um intervalo só ("bytes=0-1", "bytes=500-", "bytes=-100"). Pedido estranho recebe o arquivo inteiro; fora do arquivo, 416. */
export function rangeReply(data: Uint8Array, headers: Record<string, string>, range: string | undefined): Reply {
  const h = { ...headers, 'Accept-Ranges': 'bytes' }; const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? ''); if (!m || (m[1] === '' && m[2] === '')) return { bytes: data, headers: h }; const size = data.length;
  const from = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]); const to = m[1] === '' || m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2])); if (from > to || from >= size) return { status: 416, bytes: new Uint8Array(0), headers: { ...h, 'Content-Range': `bytes */${size}` } };
  return { status: 206, bytes: data.subarray(from, to + 1), headers: { ...h, 'Content-Range': `bytes ${from}-${to}/${size}` } };
}
