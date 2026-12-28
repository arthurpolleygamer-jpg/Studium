/** Materiais: envio, consulta, novo processamento, rejeição. Nada aqui publica nada. */
import { createHash } from 'node:crypto';
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Actor } from '../cms/revisions';
import { assertInScope, assignedSubjects, isScoped } from '../cms/scope';
import { classifiableElements } from './classifiable';
import { detectFormat } from './extract';
import { finishRun, startRun } from './history';
import { ENGINE_VERSION } from './version';
import { classifyElements, engineQueue, findDuplicates } from './pipeline';
import { LIMITS, type Flag, type Format } from './types';

export const RIGHTS = ['own', 'licensed', 'public_domain', 'authorized'] as const;
export type Rights = (typeof RIGHTS)[number];
export type DocStatus = 'received' | 'queued' | 'processing' | 'extracted' | 'structured' | 'classified' | 'needs_review' | 'approved' | 'published' | 'rejected' | 'failed';
export interface Counts { total: number; questions: number; sections: number; pending: number; approved: number; rejected: number; /** rascunho descartado no CMS: volta a depender de decisão */ discarded: number; sent: number; published: number; unclassified: number }
export interface DocSummary {
  id: number; title: string; subjectId: number; subject: string; filename: string; format: Format; size: number; sha256: string; rights: Rights; rightsNote: string; origin: string;
  status: DocStatus; error: string | null; version: number; pages: number | null; warnings: string[]; flags: Flag[]; outdated: boolean; createdBy: string | null; createdAt: string; counts: Counts;
}
interface Row { id: number; title: string; subject_id: number; subject: string; filename: string; format: Format; size: number; sha256: string; rights: Rights; rights_note: string; origin: string; status: DocStatus; error: string | null; version: number; pages: number | null; warnings: string; flags: string; extractor_version: string; author: string | null; created_at: string }
const SQL = `SELECT d.id, d.title, d.subject_id, s.name subject, d.filename, d.format, d.size, d.sha256, d.rights, d.rights_note, d.origin, d.status, d.error, d.version, d.pages, d.warnings, d.flags, d.extractor_version, u.name author, d.created_at
  FROM source_documents d JOIN curriculum_nodes s ON s.id = d.subject_id LEFT JOIN users u ON u.id = d.created_by`;
const ZERO: Counts = { total: 0, questions: 0, sections: 0, pending: 0, approved: 0, rejected: 0, discarded: 0, sent: 0, published: 0, unclassified: 0 };
function counts(db: Db, id?: number): Map<number, Counts> {
  return new Map((db.prepare(`SELECT e.document_id d, COUNT(*) total, SUM(e.kind = 'question') questions, SUM(e.kind = 'section') sections, SUM(e.status = 'pending') pending, SUM(e.status = 'approved') approved, SUM(e.status = 'rejected') rejected,
      SUM(e.status = 'sent' AND r.status <> 'discarded') sent, SUM(e.status = 'sent' AND r.status = 'discarded') discarded, SUM(e.status = 'sent' AND r.status IN ('published', 'superseded')) published, SUM(e.status = 'pending' AND e.class_status = 'pending') unclassified
      FROM document_elements e LEFT JOIN cms_revisions r ON r.id = e.revision_id WHERE (? IS NULL OR e.document_id = ?) GROUP BY e.document_id`).all(id ?? null, id ?? null) as unknown as (Counts & { d: number })[]).map(({ d, ...c }) => [d, c]));
}
/** "Aprovado" = nada mais a decidir. "Publicado" = tudo o que foi aceito já está no ar. Calculado, nunca gravado. */
function effective(status: DocStatus, c: Counts): DocStatus {
  if (status !== 'needs_review' || c.pending > 0 || c.discarded > 0 || c.total === c.rejected) return status; return c.approved === 0 && c.published === c.sent ? 'published' : 'approved';
}
const toDoc = (r: Row, c: Counts = ZERO): DocSummary => ({ id: r.id, title: r.title, subjectId: r.subject_id, subject: r.subject, filename: r.filename, format: r.format, size: r.size, sha256: r.sha256, rights: r.rights, rightsNote: r.rights_note, origin: r.origin, status: effective(r.status, c), error: r.error, version: r.version, pages: r.pages, warnings: JSON.parse(r.warnings), flags: JSON.parse(r.flags), outdated: r.version > 0 && r.extractor_version !== ENGINE_VERSION, createdBy: r.author, createdAt: r.created_at, counts: c });

export const safeFilename = (raw: string): string => (raw.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, 200) || 'arquivo';
export interface UploadInput { bytes: Uint8Array; filename: string; title: string; subjectId: number; rights: Rights; rightsNote: string; origin: string }
const manage = (a: Actor) => { if (!can(a.role, 'sources:manage')) throw forbidden('Você não tem permissão para tratar materiais.'); };

export function uploadDocument(db: Db, actor: Actor, i: UploadInput, at: Date): DocSummary {
  manage(actor); const title = i.title.trim(); const note = i.rightsNote.trim();
  if (!title || title.length > 120) throw new HttpError(400, 'invalid_title', 'O título deve ter de 1 a 120 caracteres.');
  if (!RIGHTS.includes(i.rights)) throw new HttpError(400, 'invalid_rights', 'Informe a origem dos direitos do material.');
  if (i.rights !== 'own' && !note) throw new HttpError(400, 'rights_note_required', 'Descreva a licença ou a autorização (1 a 300 caracteres).');
  if (!db.prepare('SELECT 1 FROM subjects WHERE id = ?').get(i.subjectId)) throw notFound('Disciplina não encontrada.'); assertInScope(db, actor, [i.subjectId]);
  if (!i.bytes.length) throw new HttpError(422, 'empty_file', 'Arquivo vazio.');
  const filename = safeFilename(i.filename); const format = detectFormat(i.bytes, filename);
  if (!format) throw new HttpError(415, 'unsupported_format', 'Formato não aceito, ou a extensão não combina com o conteúdo. Envie PDF, DOCX, TXT, MD, CSV ou JSON.');
  if (format !== 'pdf' && i.bytes.length > LIMITS.maxFileBytes) throw new HttpError(413, 'payload_too_large', 'Arquivo maior que 5 MB (só PDF pode chegar a 25 MB).');
  const sha256 = createHash('sha256').update(i.bytes).digest('hex'); const dup = db.prepare('SELECT id, status FROM source_documents WHERE sha256 = ?').get(sha256) as { id: number; status: string } | undefined;
  if (dup) throw conflict('duplicate_source', `Este arquivo já foi enviado (material #${dup.id})${dup.status === 'failed' ? ' e falhou no processamento: abra-o e peça um novo processamento.' : '.'}`);
  const id = transaction(db, () => {
    const now = at.toISOString(); const id = Number(db.prepare("INSERT INTO source_documents (title, subject_id, filename, format, size, sha256, data, rights, rights_note, origin, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)")
      .run(title, i.subjectId, filename, format, i.bytes.length, sha256, i.bytes, i.rights, note, i.origin.trim(), actor.id, now, now).lastInsertRowid);
    recordAudit(db, { actor, action: 'source.upload', targetType: 'source', targetId: id, detail: { format, size: i.bytes.length, rights: i.rights, subjectId: i.subjectId } }); startRun(db, id, 'full', actor.id); return id;
  });
  engineQueue(db).enqueue(id); return getDocument(db, actor, id);
}

export function listDocuments(db: Db, actor: Actor): DocSummary[] {
  const c = counts(db); const all = (db.prepare(`${SQL} ORDER BY d.id DESC`).all() as unknown as Row[]).map((r) => toDoc(r, c.get(r.id))); if (!isScoped(actor)) return all; const mine = new Set(assignedSubjects(db, actor.id)); return all.filter((d) => mine.has(d.subjectId));
}
export function getDocument(db: Db, actor: Actor, id: number): DocSummary {
  const r = db.prepare(`${SQL} WHERE d.id = ?`).get(id) as unknown as Row | undefined; if (!r) throw notFound('Material não encontrado.');
  try { assertInScope(db, actor, [r.subject_id]); } catch { throw notFound('Material não encontrado.'); } // não revela que existe
  return toDoc(r, counts(db, id).get(id));
}
export function getFile(db: Db, actor: Actor, id: number): { bytes: Uint8Array; filename: string; format: Format } { const d = getDocument(db, actor, id); return { bytes: (db.prepare('SELECT data FROM source_documents WHERE id = ?').get(id) as { data: Uint8Array }).data, filename: d.filename, format: d.format }; }
/** Documento que a pessoa pode alterar agora (parado, dentro do escopo dela). */
export function editable(db: Db, actor: Actor, id: number): DocSummary {
  manage(actor); const d = getDocument(db, actor, id); if (['received', 'queued', 'processing', 'extracted', 'structured', 'classified'].includes(d.status)) throw conflict('still_processing', 'O material ainda está sendo processado.'); if (d.status === 'rejected') throw conflict('document_rejected', 'Este material foi rejeitado. Reabra-o antes.'); return d;
}

/** `full` = relê o arquivo; `structure` = reconhece de novo a partir do texto já extraído; `classify` = só a classificação e as duplicidades. */
export function reprocess(db: Db, actor: Actor, id: number, mode: 'full' | 'structure' | 'classify'): DocSummary {
  const d = editable(db, actor, id); const failed = d.status === 'failed'; const blocks = (db.prepare('SELECT COUNT(*) n FROM document_blocks WHERE document_id = ?').get(id) as { n: number }).n;
  if (mode === 'classify' && !failed) { transaction(db, () => { const run = startRun(db, id, 'classify', actor.id); classifyElements(db, classifiableElements(db, id)); findDuplicates(db, id); finishRun(db, run, id, null); recordAudit(db, { actor, action: 'source.reprocess', targetType: 'source', targetId: id, detail: { mode } }); }); return getDocument(db, actor, id); }
  const full = mode === 'full' || blocks === 0;
  transaction(db, () => { startRun(db, id, full ? 'full' : 'structure', actor.id); db.prepare('UPDATE source_documents SET status = ?, error = NULL, attempts = 0, updated_at = ? WHERE id = ?').run(full ? 'queued' : 'extracted', new Date().toISOString(), id); recordAudit(db, { actor, action: 'source.reprocess', targetType: 'source', targetId: id, detail: { mode } }); });
  engineQueue(db).enqueue(id); return getDocument(db, actor, id);
}
export function rejectDocument(db: Db, actor: Actor, id: number, reject: boolean): DocSummary {
  manage(actor); const d = getDocument(db, actor, id);
  if (reject) { editable(db, actor, id); if (d.counts.sent) throw conflict('already_sent', 'Este material já gerou rascunhos. Trate-os em Revisões.'); } else if (d.status !== 'rejected') throw conflict('not_rejected', 'Este material não está rejeitado.');
  const blocks = d.version > 0; transaction(db, () => { db.prepare('UPDATE source_documents SET status = ?, error = NULL, updated_at = ? WHERE id = ?').run(reject ? 'rejected' : blocks ? 'needs_review' : 'queued', new Date().toISOString(), id); recordAudit(db, { actor, action: reject ? 'source.reject' : 'source.reopen', targetType: 'source', targetId: id }); });
  if (!reject && !blocks) engineQueue(db).enqueue(id); return getDocument(db, actor, id);
}
