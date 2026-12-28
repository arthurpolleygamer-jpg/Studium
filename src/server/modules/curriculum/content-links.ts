/**
 * Um conteúdo pode tratar de mais de um assunto. O PRINCIPAL é o tópico da lição (é onde a resposta conta para o domínio);
 * os demais são associações explícitas, consultáveis dos dois lados. Não movem nem copiam nada, e não mudam nenhuma trilha.
 */
import { transaction, type Db } from '../../db/connection';
import { conflict, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { getNode, need, type Actor, type CurriculumNode } from './nodes';

export type ContentType = 'lesson' | 'question';
const T = { lesson: { table: 'lesson_nodes', key: 'lesson_id' }, question: { table: 'question_nodes', key: 'question_id' } } as const;

const mainNode = (db: Db, type: ContentType, id: number): number => {
  const r = (type === 'lesson' ? db.prepare('SELECT topic_id t FROM lessons WHERE id = ?') : db.prepare('SELECT l.topic_id t FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.id = ?')).get(id) as { t: number } | undefined;
  if (!r) throw notFound('Conteúdo não encontrado.'); return r.t;
};
export interface ContentNodes { main: CurriculumNode; others: CurriculumNode[] }
export function nodesOfContent(db: Db, type: ContentType, id: number): ContentNodes {
  const main = getNode(db, mainNode(db, type, id));
  return { main, others: (db.prepare(`SELECT node_id n FROM ${T[type].table} WHERE ${T[type].key} = ? ORDER BY created_at, node_id`).all(id) as { n: number }[]).map((r) => getNode(db, r.n)) };
}
export interface NodeContent { lessons: { id: number; title: string; main: boolean }[]; questions: { id: number; prompt: string; main: boolean }[] }
/** O que trata deste elemento: como assunto principal ou associado. */
export function contentOfNode(db: Db, nodeId: number): NodeContent {
  const flag = <R extends { main: number }>(rows: R[]) => rows.map((r) => ({ ...r, main: r.main === 1 }));
  return {
    lessons: flag(db.prepare('SELECT id, title, 1 main FROM lessons WHERE topic_id = ? UNION ALL SELECT l.id, l.title, 0 FROM lesson_nodes x JOIN lessons l ON l.id = x.lesson_id WHERE x.node_id = ? ORDER BY 3 DESC, 1').all(nodeId, nodeId) as { id: number; title: string; main: number }[]),
    questions: flag(db.prepare('SELECT q.id, q.prompt, 1 main FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.topic_id = ? UNION ALL SELECT q.id, q.prompt, 0 FROM question_nodes x JOIN questions q ON q.id = x.question_id WHERE x.node_id = ? ORDER BY 3 DESC, 1').all(nodeId, nodeId) as { id: number; prompt: string; main: number }[]),
  };
}
export function linkContent(db: Db, actor: Actor, type: ContentType, id: number, nodeId: number): ContentNodes {
  need(actor, 'structure:manage'); getNode(db, nodeId);
  return transaction(db, () => {
    if (mainNode(db, type, id) === nodeId) throw conflict('already_main', 'Este já é o assunto principal do conteúdo.');
    const r = db.prepare(`INSERT OR IGNORE INTO ${T[type].table} (${T[type].key}, node_id, created_by, created_at) VALUES (?, ?, ?, ?)`).run(id, nodeId, actor.id, new Date().toISOString());
    if (Number(r.changes) === 0) throw conflict('link_exists', 'Este conteúdo já está associado a esse assunto.');
    recordAudit(db, { actor, action: 'content.link', targetType: type, targetId: id, detail: { node: nodeId } }); return nodesOfContent(db, type, id);
  });
}
export function unlinkContent(db: Db, actor: Actor, type: ContentType, id: number, nodeId: number): ContentNodes {
  need(actor, 'structure:manage');
  return transaction(db, () => {
    if (Number(db.prepare(`DELETE FROM ${T[type].table} WHERE ${T[type].key} = ? AND node_id = ?`).run(id, nodeId).changes) === 0) throw notFound('Associação não encontrada.');
    recordAudit(db, { actor, action: 'content.unlink', targetType: type, targetId: id, detail: { node: nodeId } }); return nodesOfContent(db, type, id);
  });
}
