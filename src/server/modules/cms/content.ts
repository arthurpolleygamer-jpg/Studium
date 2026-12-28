/** Navegação pelo conteúdo VIVO (aulas/questões já publicadas ou arquivadas) para o painel. */
import type { Db } from '../../db/connection';
import { forbidden } from '../../http/errors';
import { can } from '../admin/permissions';
import type { Actor } from './revisions';
import { assignedSubjects, isScoped } from './scope';

export interface LiveItem {
  entityType: 'lesson' | 'question' | 'exam';
  id: number;
  /** Título da aula ou enunciado da questão. */
  title: string;
  status: 'published' | 'archived';
  version: number;
  lessonId: number | null;
  topic: string;
  subject: string;
  /** Existe rascunho/revisão em andamento para este conteúdo (id), ou null. */
  openRevisionId: number | null;
  /** Simulado: quantas questões dele deixaram de estar publicadas (0 = íntegro). */
  problemCount?: number;
}

export function listLive(
  db: Db, actor: Actor,
  opts: { entityType: 'lesson' | 'question' | 'exam'; status?: 'published' | 'archived'; lessonId?: number; q?: string; ids?: number[]; limit: number; offset: number },
): LiveItem[] {
  if (!can(actor.role, 'content:read')) throw forbidden('Você não tem permissão para ver o conteúdo.');
  if (opts.entityType === 'exam') return listExams(db, actor, opts);
  const where: string[] = []; const args: (string | number)[] = [];
  if (opts.ids) { where.push(`x.id IN (${opts.ids.map(() => '?').join(',')})`); args.push(...opts.ids); }
  if (isScoped(actor)) {
    const mine = assignedSubjects(db, actor.id);
    where.push(`t.subject_id IN (${mine.map(() => '?').join(',')})`); args.push(...mine);
  }
  if (opts.status) { where.push('x.status = ?'); args.push(opts.status); }
  if (opts.lessonId !== undefined) { where.push(opts.entityType === 'lesson' ? 'x.id = ?' : 'x.lesson_id = ?'); args.push(opts.lessonId); }
  if (opts.q) {
    const col = opts.entityType === 'lesson' ? 'x.title' : 'x.prompt';
    where.push(`${col} LIKE ? ESCAPE '\\'`); args.push(`%${opts.q.replace(/[\\%_]/g, '\\$&')}%`);
  }
  const isLesson = opts.entityType === 'lesson';
  const sql = `
    SELECT x.id, ${isLesson ? 'x.title' : 'x.prompt'} AS title, x.status, x.version, ${isLesson ? 'NULL' : 'x.lesson_id'} AS lesson_id,
           t.name AS topic, s.name AS subject,
           (SELECT r.id FROM cms_revisions r WHERE r.entity_type = ? AND r.entity_id = x.id AND r.status IN ('draft','in_review','approved') LIMIT 1) AS open_rev
      FROM ${isLesson ? 'lessons x JOIN topics t ON t.id = x.topic_id' : 'questions x JOIN lessons l ON l.id = x.lesson_id JOIN topics t ON t.id = l.topic_id'}
      JOIN subjects s ON s.id = t.subject_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY s.id, t.position, x.id LIMIT ? OFFSET ?`;
  const rows = db.prepare(sql).all(opts.entityType, ...args, opts.limit, opts.offset) as {
    id: number; title: string; status: 'published' | 'archived'; version: number; lesson_id: number | null; topic: string; subject: string; open_rev: number | null }[];
  return rows.map((r) => ({ entityType: opts.entityType, id: r.id, title: r.title, status: r.status, version: r.version, lessonId: r.lesson_id, topic: r.topic, subject: r.subject, openRevisionId: r.open_rev }));
}

/** Simulados atravessam disciplinas: papéis com escopo (professor) não os veem. */
function listExams(db: Db, actor: Actor, opts: { status?: 'published' | 'archived'; q?: string; ids?: number[]; limit: number; offset: number }): LiveItem[] {
  if (isScoped(actor)) return [];
  const where: string[] = []; const args: (string | number)[] = [];
  if (opts.status) { where.push('e.status = ?'); args.push(opts.status); }
  if (opts.ids) { where.push(`e.id IN (${opts.ids.map(() => '?').join(',')})`); args.push(...opts.ids); }
  if (opts.q) { where.push(`e.title LIKE ? ESCAPE '\\'`); args.push(`%${opts.q.replace(/[\\%_]/g, '\\$&')}%`); }
  const rows = db.prepare(`
    SELECT e.id, e.title, e.status, e.version, e.duration_minutes,
           (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) AS n,
           (SELECT COUNT(*) FROM exam_questions eq JOIN questions q ON q.id = eq.question_id JOIN lessons l ON l.id = q.lesson_id
             WHERE eq.exam_id = e.id AND (q.status <> 'published' OR l.status <> 'published')) AS broken,
           (SELECT r.id FROM cms_revisions r WHERE r.entity_type = 'exam' AND r.entity_id = e.id AND r.status IN ('draft','in_review','approved') LIMIT 1) AS open_rev
      FROM exams e ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.id LIMIT ? OFFSET ?`)
    .all(...args, opts.limit, opts.offset) as { id: number; title: string; status: 'published' | 'archived'; version: number; duration_minutes: number; n: number; broken: number; open_rev: number | null }[];
  return rows.map((r) => ({ entityType: 'exam', id: r.id, title: r.title, status: r.status, version: r.version, lessonId: null,
    topic: `${r.n} questões · ${r.duration_minutes} min`, subject: 'Simulado', openRevisionId: r.open_rev, problemCount: r.broken }));
}
