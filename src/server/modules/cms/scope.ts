/**
 * Escopo por disciplina (papel Professor). Toda decisão passa por aqui:
 * descobre a disciplina do alvo e confere com as atribuídas ao usuário.
 */
import type { Db } from '../../db/connection';
import { forbidden } from '../../http/errors';
import { SCOPED_ROLES } from '../admin/permissions';
import type { EntityType } from './data';
import type { Actor } from './revisions';

export const isScoped = (a: Actor): boolean => SCOPED_ROLES.includes(a.role);

export function assignedSubjects(db: Db, userId: number): number[] {
  return (db.prepare('SELECT subject_id FROM teacher_subjects WHERE user_id = ? ORDER BY subject_id').all(userId) as { subject_id: number }[]).map((r) => r.subject_id);
}

const asInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

export function subjectOfTopic(db: Db, topicId: unknown): number | null {
  const id = asInt(topicId);
  if (id === null) return null;
  return (db.prepare('SELECT subject_id s FROM topics WHERE id = ?').get(id) as { s: number } | undefined)?.s ?? null;
}
export function subjectOfLesson(db: Db, lessonId: unknown): number | null {
  const id = asInt(lessonId);
  if (id === null) return null;
  return (db.prepare('SELECT t.subject_id s FROM lessons l JOIN topics t ON t.id = l.topic_id WHERE l.id = ?').get(id) as { s: number } | undefined)?.s ?? null;
}
export function subjectOfEntity(db: Db, type: EntityType, id: number): number | null {
  if (type === 'lesson') return subjectOfLesson(db, id);
  // Simulado atravessa disciplinas: não pertence a nenhuma (papel com escopo nunca o acessa).
  if (type === 'exam') return null;
  const q = db.prepare('SELECT lesson_id l FROM questions WHERE id = ?').get(id) as { l: number } | undefined;
  return q ? subjectOfLesson(db, q.l) : null;
}
/** Disciplina que os DADOS de uma revisão apontam (tópico da lição / lição da questão). */
export function subjectOfData(db: Db, type: EntityType, data: Record<string, unknown>): number | null {
  if (type === 'exam') return null;
  return type === 'lesson' ? subjectOfTopic(db, data['topicId']) : subjectOfLesson(db, data['lessonId']);
}

/** Lança 403 se o ator tem escopo e algum alvo está fora das suas disciplinas (ou é desconhecido). */
export function assertInScope(db: Db, actor: Actor, subjects: (number | null)[]): void {
  if (!isScoped(actor)) return;
  const mine = new Set(assignedSubjects(db, actor.id));
  for (const s of subjects) {
    if (s === null || !mine.has(s)) throw forbidden('Esta disciplina não está atribuída a você.');
  }
}
