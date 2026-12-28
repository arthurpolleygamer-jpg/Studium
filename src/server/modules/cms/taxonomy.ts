/** Bancos de questões e referências. Direitos e verificação são decisões HUMANAS, auditadas. */
import type { Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can, type Permission } from '../admin/permissions';
import type { Actor } from './revisions';

const need = (a: Actor, p: Permission) => { if (!can(a.role, p)) throw forbidden('Você não tem permissão para esta ação.'); };

export type RightsStatus = 'unverified' | 'cleared' | 'authorial' | 'licensed';
export interface Bank { id: number; slug: string; name: string; kind: 'authorial' | 'official' | 'licensed'; institution: string | null; rightsStatus: RightsStatus; notes: string | null }

const bankOf = (r: any): Bank => ({ id: r.id, slug: r.slug, name: r.name, kind: r.kind, institution: r.institution, rightsStatus: r.rights_status, notes: r.notes });

export function listBanks(db: Db): Bank[] {
  return (db.prepare('SELECT * FROM question_banks ORDER BY id').all() as unknown[]).map(bankOf);
}

export function createBank(db: Db, actor: Actor, input: { slug: string; name: string; kind: Bank['kind']; institution?: string; notes?: string }): Bank {
  need(actor, 'structure:manage');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(input.slug) || input.slug.length > 60) throw new HttpError(400, 'invalid_slug', 'Identificador inválido.');
  if (!input.name.trim() || input.name.length > 120) throw new HttpError(400, 'invalid_name', 'Nome inválido.');
  try {
    // Todo banco nasce "não verificado" (autoral = verificado por definição só no banco do STUDIUM).
    const id = Number(db.prepare('INSERT INTO question_banks (slug, name, kind, institution, notes, rights_status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(input.slug, input.name.trim(), input.kind, input.institution ?? null, input.notes ?? null, input.kind === 'authorial' ? 'authorial' : 'unverified').lastInsertRowid);
    recordAudit(db, { actor, action: 'bank.create', targetType: 'bank', targetId: id, detail: { kind: input.kind } });
    return bankOf(db.prepare('SELECT * FROM question_banks WHERE id = ?').get(id));
  } catch (e) {
    if (e instanceof Error && /UNIQUE/.test(e.message)) throw conflict('slug_taken', 'Já existe um banco com este identificador.');
    throw e;
  }
}

/** Decisão de direitos (ex.: parecer jurídico): só quem gerencia estrutura, sempre auditada. */
export function setBankRights(db: Db, actor: Actor, bankId: number, status: RightsStatus, note: string): Bank {
  need(actor, 'structure:manage');
  const b = db.prepare('SELECT * FROM question_banks WHERE id = ?').get(bankId) as any;
  if (!b) throw notFound('Banco não encontrado.');
  if (b.kind === 'authorial' ? status !== 'authorial' : status === 'authorial') {
    throw new HttpError(422, 'invalid_rights', 'Situação de direitos incompatível com o tipo do banco.');
  }
  if (!note.trim()) throw new HttpError(400, 'note_required', 'Registre a base da decisão (ex.: parecer, licença).');
  db.prepare('UPDATE question_banks SET rights_status = ?, notes = ? WHERE id = ?').run(status, note.trim().slice(0, 1000), bankId);
  recordAudit(db, { actor, action: 'bank.rights', targetType: 'bank', targetId: bankId, detail: { from: b.rights_status, to: status } });
  return bankOf(db.prepare('SELECT * FROM question_banks WHERE id = ?').get(bankId));
}

export interface Reference { id: number; title: string; kind: string; url: string | null; author: string | null; year: number | null; verified: boolean }

export function createReference(db: Db, actor: Actor, input: { title: string; kind: 'book' | 'article' | 'law' | 'site' | 'exam' | 'other'; url?: string; author?: string; year?: number }): Reference {
  need(actor, 'content:draft');
  if (!input.title.trim() || input.title.length > 300) throw new HttpError(400, 'invalid_title', 'Título inválido.');
  if (input.url !== undefined && !/^https?:\/\/\S+$/i.test(input.url)) throw new HttpError(400, 'invalid_url', 'URL deve começar com http:// ou https://.');
  const id = Number(db.prepare('INSERT INTO content_references (title, kind, url, author, year, created_by) VALUES (?, ?, ?, ?, ?, ?)')
    .run(input.title.trim(), input.kind, input.url ?? null, input.author ?? null, input.year ?? null, actor.id).lastInsertRowid);
  recordAudit(db, { actor, action: 'reference.create', targetType: 'reference', targetId: id });
  return getReference(db, id);
}

/** Verificar = uma pessoa conferiu a fonte. Quem cadastrou não verifica a própria referência. */
export function verifyReference(db: Db, actor: Actor, id: number): Reference {
  need(actor, 'content:review');
  const r = db.prepare('SELECT created_by, edited_by, kind, legal_status, consolidated_at FROM content_references WHERE id = ?').get(id) as { created_by: number | null; edited_by: number | null; kind: string; legal_status: string | null; consolidated_at: string | null } | undefined;
  if (!r) throw notFound('Referência não encontrada.');
  if (r.created_by === actor.id || r.edited_by === actor.id) throw forbidden('Você não pode verificar a referência que cadastrou ou alterou.');
  if (r.kind === 'law' && (r.legal_status === null || r.consolidated_at === null)) throw new HttpError(409, 'legal_info_required', 'Informe a vigência e a data do texto consolidado antes de verificar uma fonte legal.');
  db.prepare("UPDATE content_references SET verified_by = ?, verified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(actor.id, id);
  recordAudit(db, { actor, action: 'reference.verify', targetType: 'reference', targetId: id });
  return getReference(db, id);
}

export function getReference(db: Db, id: number): Reference {
  const r = db.prepare('SELECT * FROM content_references WHERE id = ?').get(id) as any;
  if (!r) throw notFound('Referência não encontrada.');
  return { id: r.id, title: r.title, kind: r.kind, url: r.url, author: r.author, year: r.year, verified: r.verified_at !== null };
}

export function listReferences(db: Db, opts: { limit: number; offset: number }): Reference[] {
  return (db.prepare('SELECT id FROM content_references ORDER BY id DESC LIMIT ? OFFSET ?').all(opts.limit, opts.offset) as { id: number }[]).map((r) => getReference(db, r.id));
}
