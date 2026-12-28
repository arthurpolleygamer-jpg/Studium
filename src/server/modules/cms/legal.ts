/**
 * Fontes legais (14.1). Regra de produto: legislação desatualizada NUNCA é apresentada como vigente.
 * Uma fonte só sustenta conteúdo publicado se: (1) alguém declarou que está EM VIGOR, (2) informou a data do texto
 * consolidado consultado, (3) OUTRA pessoa verificou, e (4) essa verificação tem no máximo LEGAL_MAX_AGE_DAYS dias.
 * Alterar qualquer dado legal zera a verificação.
 */
import type { Db } from '../../db/connection';
import { HttpError, badRequest, forbidden, notFound } from '../../http/errors';
import { isValidIsoDate } from '../../lib/time';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Actor } from './revisions';

export const LEGAL_MAX_AGE_DAYS = 180;
/** Texto que fala de norma jurídica: exige fonte legal vigente. Heurística propositalmente ampla (melhor pedir fonte a mais). */
export const LEGAL_PATTERN = /\b(art(igo)?s?\.?\s*\d+|lei\s*(complementar\s*)?(n[ºo°.]*\s*)?\d|decreto(-lei)?\s*(n[ºo°.]*\s*)?\d|constitui[cç][aã]o federal|\bCF\/?\s*88|emenda constitucional|s[uú]mula\s*(vinculante\s*)?\d|medida provis[oó]ria|\bCLT\b|\bCPC\b|\bCTB\b|c[oó]digo (civil|penal|tribut[aá]rio|de defesa))/i;

export type LegalStatus = 'in_force' | 'repealed' | 'superseded';
export interface LegalInfo {
  id: number; title: string; legalKey: string | null; status: LegalStatus | null; consolidatedAt: string | null;
  supersededBy: number | null; verifiedAt: string | null; url: string | null;
  /** apta a sustentar conteúdo publicado agora? */ usable: boolean; problems: string[];
}
interface Row { id: number; title: string; kind: string; url: string | null; legal_key: string | null; legal_status: LegalStatus | null; consolidated_at: string | null; superseded_by: number | null; verified_at: string | null; created_by: number | null; edited_by: number | null }

const daysSince = (iso: string, now: Date) => (now.getTime() - Date.parse(iso)) / 86_400_000;

/** Por que esta fonte NÃO pode sustentar conteúdo publicado (lista vazia = pode). */
export function legalProblems(r: Pick<Row, 'kind' | 'legal_status' | 'consolidated_at' | 'verified_at' | 'legal_key'>, now: Date): string[] {
  const p: string[] = [];
  if (r.kind !== 'law') return ['não é uma fonte legal'];
  if (r.legal_status === null || r.legal_key === null) p.push('sem dados de vigência (informe norma, situação e data do texto consolidado)');
  else if (r.legal_status !== 'in_force') p.push(r.legal_status === 'repealed' ? 'norma revogada' : 'norma substituída por outra');
  if (r.consolidated_at === null) p.push('sem data do texto consolidado');
  if (r.verified_at === null) p.push('ainda não verificada por uma pessoa');
  else if (daysSince(r.verified_at, now) > LEGAL_MAX_AGE_DAYS) p.push(`verificação com mais de ${LEGAL_MAX_AGE_DAYS} dias (reverifique a vigência)`);
  return p;
}
const toInfo = (r: Row, now: Date): LegalInfo => {
  const problems = legalProblems(r, now);
  return { id: r.id, title: r.title, legalKey: r.legal_key, status: r.legal_status, consolidatedAt: r.consolidated_at, supersededBy: r.superseded_by, verifiedAt: r.verified_at, url: r.url, usable: problems.length === 0, problems };
};

export function listLegal(db: Db, actor: Actor, now: Date): LegalInfo[] {
  if (!can(actor.role, 'content:read')) throw forbidden();
  return (db.prepare("SELECT * FROM content_references WHERE kind = 'law' ORDER BY title, id").all() as unknown as Row[]).map((r) => toInfo(r, now));
}

export interface LegalInput { legalKey: string; status: LegalStatus; consolidatedAt: string; supersededBy?: number | null }
function checkInput(db: Db, id: number, i: LegalInput, now: Date): void {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(i.legalKey) || i.legalKey.length > 80) throw badRequest('invalid_legal_key', 'Identificador da norma inválido (ex.: lei-8112-1990).');
  if (!isValidIsoDate(i.consolidatedAt) || Date.parse(`${i.consolidatedAt}T00:00:00Z`) > now.getTime() + 86_400_000) throw badRequest('invalid_date', 'Data do texto consolidado inválida (AAAA-MM-DD, não pode ser futura).');
  if (i.status === 'superseded') {
    if (!i.supersededBy) throw badRequest('superseded_by_required', 'Informe a fonte que substitui esta.');
    if (i.supersededBy === id) throw badRequest('invalid_superseded_by', 'Uma fonte não substitui a si mesma.');
    if (!db.prepare("SELECT 1 FROM content_references WHERE id = ? AND kind = 'law'").get(i.supersededBy)) throw badRequest('invalid_superseded_by', 'Fonte substituta inexistente.');
  } else if (i.supersededBy) throw badRequest('invalid_superseded_by', 'Só uma fonte "substituída" aponta para a substituta.');
}

/** Declara vigência/versão de uma fonte legal. Zera a verificação: outra pessoa precisa conferir de novo. */
export function setLegalInfo(db: Db, actor: Actor, id: number, i: LegalInput, now: Date): LegalInfo {
  if (!can(actor.role, 'content:draft') && !can(actor.role, 'content:review')) throw forbidden();
  const r = db.prepare('SELECT * FROM content_references WHERE id = ?').get(id) as unknown as Row | undefined;
  if (!r) throw notFound('Referência não encontrada.');
  if (r.kind !== 'law') throw new HttpError(409, 'not_a_law', 'Só fontes do tipo "lei" têm dados de vigência.');
  checkInput(db, id, i, now);
  db.prepare('UPDATE content_references SET legal_key = ?, legal_status = ?, consolidated_at = ?, superseded_by = ?, edited_by = ?, verified_by = NULL, verified_at = NULL WHERE id = ?')
    .run(i.legalKey, i.status, i.consolidatedAt, i.status === 'superseded' ? i.supersededBy! : null, actor.id, id);
  recordAudit(db, { actor, action: 'legal.update', targetType: 'reference', targetId: id, detail: { legalKey: i.legalKey, status: i.status, consolidatedAt: i.consolidatedAt } });
  return toInfo(db.prepare('SELECT * FROM content_references WHERE id = ?').get(id) as unknown as Row, now);
}

/** Questões PUBLICADAS que dependem de fonte legal que deixou de servir (revogada, substituída ou verificação vencida). */
export function staleLegalQuestions(db: Db, actor: Actor, now: Date): { questionId: number; prompt: string; referenceId: number; referenceTitle: string; problems: string[] }[] {
  if (!can(actor.role, 'content:read')) throw forbidden();
  const rows = db.prepare(
    `SELECT q.id qid, q.prompt, r.* FROM question_references qr JOIN questions q ON q.id = qr.question_id AND q.status = 'published'
       JOIN content_references r ON r.id = qr.reference_id AND r.kind = 'law' ORDER BY q.id`,
  ).all() as unknown as (Row & { qid: number; prompt: string })[];
  const out: { questionId: number; prompt: string; referenceId: number; referenceTitle: string; problems: string[] }[] = [];
  for (const r of rows) { const problems = legalProblems(r, now); if (problems.length) out.push({ questionId: r.qid, prompt: r.prompt.slice(0, 140), referenceId: r.id, referenceTitle: r.title, problems }); }
  return out;
}
