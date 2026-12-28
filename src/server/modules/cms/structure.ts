/** Onde o conteúdo se encaixa: disciplina → tópico → lição, para a equipe escolher ao escrever. Não depende de trilha nem de prova. */
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { createNodeIn, getTree, need, type TreeNode } from '../curriculum/nodes';
import { ensurePathIn, ensureSectionIn, ensureStageIn } from '../curriculum/paths';
import { assignedSubjects, isScoped } from './scope';
import type { Actor } from './revisions';

export interface StructureLesson { id: number; title: string; status: 'published' | 'archived'; version: number; questions: { total: number; published: number } }
export interface StructureTopic { id: number; name: string; /** Caminho entre a disciplina e o tópico ("Álgebra › Equações"); vazio = direto na disciplina. */ unit: string; lessons: StructureLesson[] }
export interface StructureSubject { id: number; name: string; topics: StructureTopic[] }

/** Todas as disciplinas com seus tópicos (último nível de cada ramo), inclusive o que está fora de qualquer trilha. Professor vê só as atribuídas. */
export function getStructure(db: Db, actor: Actor): StructureSubject[] {
  need(actor, 'content:read');
  const mine = isScoped(actor) ? assignedSubjects(db, actor.id) : undefined;
  const lessons = new Map<number, StructureLesson[]>();
  for (const l of db.prepare(
    `SELECT l.id, l.topic_id, l.title, l.status, l.version, COUNT(q.id) AS total, COALESCE(SUM(q.status = 'published'), 0) AS published
       FROM lessons l LEFT JOIN questions q ON q.lesson_id = l.id GROUP BY l.id ORDER BY l.position, l.id`,
  ).all() as { id: number; topic_id: number; title: string; status: 'published' | 'archived'; version: number; total: number; published: number }[]) {
    const list = lessons.get(l.topic_id) ?? []; list.push({ id: l.id, title: l.title, status: l.status, version: l.version, questions: { total: l.total, published: l.published } }); lessons.set(l.topic_id, list);
  }
  const out: StructureSubject[] = [];
  const topicsOf = (list: TreeNode[], trail: string[]): StructureTopic[] => list.flatMap((n) => (n.children.length ? topicsOf(n.children, [...trail, n.name]) : [{ id: n.id, name: n.name, unit: trail.join(' › '), lessons: lessons.get(n.id) ?? [] }]));
  const walk = (list: TreeNode[]): void => { for (const n of list) { if (n.subjectId === n.id) out.push({ id: n.id, name: n.name, topics: topicsOf(n.children, []) }); else walk(n.children); } };
  walk(getTree(db, mine)); return out;
}

const slugTaken = <T>(message: string, fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof HttpError && e.code === 'slug_taken') throw conflict('slug_taken', message); throw e; } };

/** Atalho: cria a disciplina na árvore e já a põe na trilha do objetivo informado. */
export function createSubject(db: Db, actor: Actor, input: { goalId: number; slug: string; name: string }): { id: number } {
  need(actor, 'structure:manage');
  const goal = db.prepare('SELECT id, name FROM goals WHERE id = ?').get(input.goalId) as { id: number; name: string } | undefined; if (!goal) throw notFound('Objetivo não encontrado.');
  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM subjects WHERE slug = ?').get(input.slug)) throw conflict('slug_taken', 'Já existe uma disciplina com este identificador.');
    const id = createNodeIn(db, actor, { parentId: null, nodeType: 'disciplina', slug: input.slug, name: input.name });
    ensureSectionIn(db, ensurePathIn(db, goal.id, goal.name), id);
    recordAudit(db, { actor, action: 'structure.subject_create', targetType: 'subject', targetId: id }); return { id };
  });
}

/** Atalho: cria o tópico na disciplina e o põe em toda trilha que já tenha essa disciplina. */
export function createTopic(
  db: Db, actor: Actor,
  input: { subjectId: number; slug: string; name: string; description: string; prerequisiteTopicId?: number | null | undefined },
): { id: number } {
  need(actor, 'structure:manage');
  const description = input.description.trim();
  if (!description || description.length > 500) throw new HttpError(400, 'invalid_description', 'Descrição inválida (1 a 500 caracteres).');
  if (!db.prepare('SELECT 1 FROM subjects WHERE id = ?').get(input.subjectId)) throw notFound('Disciplina não encontrada.');
  return transaction(db, () => {
    const sections = db.prepare('SELECT id, path_id p FROM path_sections WHERE node_id = ? ORDER BY id').all(input.subjectId) as { id: number; p: number }[];
    const pre = input.prerequisiteTopicId ?? null;
    if (pre !== null && !sections.some((s) => db.prepare('SELECT 1 FROM path_stages WHERE path_id = ? AND node_id = ?').get(s.p, pre))) throw new HttpError(422, 'invalid_prerequisite', 'Pré-requisito inexistente ou de outro objetivo.');
    if (db.prepare('SELECT 1 FROM topics WHERE subject_id = ? AND slug = ?').get(input.subjectId, input.slug)) throw conflict('slug_taken', 'Já existe um tópico com este identificador nesta disciplina.');
    const id = slugTaken('Já existe um tópico com este identificador nesta disciplina.', () => createNodeIn(db, actor, { parentId: input.subjectId, nodeType: 'topico', slug: input.slug, name: input.name, description }));
    for (const s of sections) ensureStageIn(db, s.p, s.id, id, { requires: pre === null ? [] : [pre] });
    recordAudit(db, { actor, action: 'structure.topic_create', targetType: 'topic', targetId: id }); return { id };
  });
}

/** Define (substitui) as disciplinas de um professor. Só admin+; o alvo precisa ser professor. */
export function setTeacherSubjects(db: Db, actor: Actor, userId: number, subjectIds: number[]): number[] {
  need(actor, 'users:update_role');
  const u = db.prepare('SELECT role FROM users WHERE id = ?').get(userId) as { role: string } | undefined;
  if (!u) throw notFound('Usuário não encontrado.');
  if (u.role !== 'teacher') throw new HttpError(422, 'not_a_teacher', 'Só professores têm disciplinas atribuídas.');
  const ids = [...new Set(subjectIds)];
  for (const id of ids) if (!db.prepare('SELECT 1 FROM subjects WHERE id = ?').get(id)) throw new HttpError(422, 'invalid_subject', `Disciplina ${id} inexistente.`);
  return transaction(db, () => {
    db.prepare('DELETE FROM teacher_subjects WHERE user_id = ?').run(userId);
    const ins = db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)');
    for (const id of ids) ins.run(userId, id);
    recordAudit(db, { actor, action: 'user.subjects_set', targetType: 'user', targetId: userId, detail: { subjects: ids.sort((a, b) => a - b) } });
    return assignedSubjects(db, userId);
  });
}
