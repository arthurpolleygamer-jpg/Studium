/** Relações entre elementos de partes diferentes da árvore. São sugestões até OUTRA pessoa confirmar; não mudam nenhuma trilha sozinhas. */
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { getNode, need, type Actor } from './nodes';

export type RelationKind = 'requires' | 'related';
export interface NodeRelation { id: number; kind: RelationKind; fromId: number; toId: number; status: 'pending' | 'confirmed' }
const toRelation = (r: { id: number; kind: RelationKind; from_id: number; to_id: number; status: 'pending' | 'confirmed' }): NodeRelation => ({ id: r.id, kind: r.kind, fromId: r.from_id, toId: r.to_id, status: r.status });
const find = (db: Db, id: number): NodeRelation & { createdBy: number | null } => {
  const r = db.prepare('SELECT * FROM node_relations WHERE id = ?').get(id) as { id: number; kind: RelationKind; from_id: number; to_id: number; status: 'pending' | 'confirmed'; created_by: number | null } | undefined;
  if (!r) throw notFound('Relação não encontrada.'); return { ...toRelation(r), createdBy: r.created_by };
};

/** requires: `from` exige `to`. related: vale nos dois sentidos (guardada uma vez só). */
export function createRelation(db: Db, actor: Actor, input: { kind: RelationKind; fromId: number; toId: number }): NodeRelation {
  need(actor, 'structure:manage'); getNode(db, input.fromId); getNode(db, input.toId);
  if (input.fromId === input.toId) throw new HttpError(422, 'same_node', 'Escolha dois elementos diferentes.');
  const [from, to] = input.kind === 'related' && input.fromId > input.toId ? [input.toId, input.fromId] : [input.fromId, input.toId];
  return transaction(db, () => {
    try {
      const id = Number(db.prepare('INSERT INTO node_relations (kind, from_id, to_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(input.kind, from, to, actor.id, new Date().toISOString()).lastInsertRowid);
      recordAudit(db, { actor, action: 'relation.create', targetType: 'node_relation', targetId: id, detail: { kind: input.kind, from, to } }); return find(db, id);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      if (/relation_cycle/.test(m)) throw conflict('relation_cycle', 'Isso criaria um círculo de pré-requisitos.');
      if (/UNIQUE/.test(m)) throw conflict('relation_exists', 'Esta relação já existe.');
      throw e;
    }
  });
}
export function confirmRelation(db: Db, actor: Actor, id: number): NodeRelation {
  need(actor, 'content:review');
  return transaction(db, () => {
    const r = find(db, id); if (r.status === 'confirmed') return r;
    if (r.createdBy === actor.id) throw forbidden('Quem criou a relação não pode confirmá-la.');
    db.prepare("UPDATE node_relations SET status = 'confirmed', confirmed_by = ?, confirmed_at = ? WHERE id = ?").run(actor.id, new Date().toISOString(), id);
    recordAudit(db, { actor, action: 'relation.confirm', targetType: 'node_relation', targetId: id }); return find(db, id);
  });
}
export function removeRelation(db: Db, actor: Actor, id: number): void {
  need(actor, 'structure:manage');
  transaction(db, () => { const r = find(db, id); db.prepare('DELETE FROM node_relations WHERE id = ?').run(id); recordAudit(db, { actor, action: 'relation.remove', targetType: 'node_relation', targetId: id, detail: { kind: r.kind, from: r.fromId, to: r.toId } }); });
}
export const listRelations = (db: Db, nodeId?: number): NodeRelation[] =>
  (nodeId === undefined ? db.prepare('SELECT * FROM node_relations ORDER BY id').all() : db.prepare('SELECT * FROM node_relations WHERE from_id = ? OR to_id = ? ORDER BY id').all(nodeId, nodeId)).map((r) => toRelation(r as never));
