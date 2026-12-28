/** O que uma mudança (regra, termo, ajuste, árvore) afeta. Só mostra: nenhum item é reclassificado nem conteúdo publicado muda por causa disto. */
import type { Db } from '../../db/connection';
import { classify, type Rule } from './classify';
import { classifiableElements } from './classifiable';
import { loadEngine } from './knowledge';

export interface Affected { elementId: number; documentId: number; document: string; text: string; before: string; after: string; /** o que acontece se reclassificar */ effect: 'changes' | 'protected' }
export interface Harm { elementId: number; documentId: number; text: string; confirmed: string; after: string }
const textOf = (f: { where: string; text: string }[]) => (f.find((x) => x.where !== 'título')?.text ?? f[0]?.text ?? '').slice(0, 140);
export function primaries(db: Db): Map<number, { node: number | null; human: boolean }> {
  return new Map((db.prepare("SELECT e.id, n.node_id, e.class_status = 'confirmed' human FROM document_elements e LEFT JOIN element_nodes n ON n.element_id = e.id AND n.role = 'primary'").all() as { id: number; node_id: number | null; human: number }[]).map((r) => [r.id, { node: r.node_id, human: r.human === 1 }]));
}
const namesOf = (db: Db) => new Map((db.prepare('SELECT id, name FROM curriculum_nodes').all() as { id: number; name: string }[]).map((n) => [n.id, n.name]));

/** Itens cuja sugestão de hoje é diferente da que está gravada. */
export function impact(db: Db): { total: number; affected: Affected[]; documents: { id: number; title: string; changes: number }[] } {
  const e = loadEngine(db); const names = namesOf(db); const now = primaries(db); const titles = new Map((db.prepare("SELECT id, title FROM source_documents WHERE status <> 'rejected'").all() as { id: number; title: string }[]).map((d) => [d.id, d.title])); const affected: Affected[] = []; const els = classifiableElements(db, undefined, true).filter((x) => titles.has(x.documentId));
  for (const el of els) { const c = classify(el.fields, e.dict, e.rules, e.settings); const cur = now.get(el.id)!; const next = c.primary !== null && e.subjectOf.get(c.primary) !== el.subjectId ? null : c.primary; if (next === cur.node || (cur.human && next === null)) continue; affected.push({ elementId: el.id, documentId: el.documentId, document: titles.get(el.documentId)!, text: textOf(el.fields), before: cur.node === null ? 'Pendente' : names.get(cur.node)!, after: next === null ? `Pendente: ${c.reason || 'é de outra disciplina'}` : names.get(next)!, effect: cur.human ? 'protected' : 'changes' }); }
  const docs = new Map<number, number>(); for (const a of affected) if (a.effect === 'changes') docs.set(a.documentId, (docs.get(a.documentId) ?? 0) + 1); return { total: els.length, affected: affected.slice(0, 300), documents: [...docs].map(([id, changes]) => ({ id, title: titles.get(id)!, changes })) };
}

/** Regressão: itens que uma pessoa confirmou, que o motor acertaria sem a regra e erraria com ela. */
export function harmOf(db: Db, rule: Rule, others: readonly Rule[]): Harm[] {
  const e = loadEngine(db); const names = namesOf(db); const now = primaries(db); const out: Harm[] = [];
  for (const el of classifiableElements(db, undefined, true)) { const cur = now.get(el.id)!; if (!cur.human || cur.node === null) continue; if (classify(el.fields, e.dict, others, e.settings).primary !== cur.node) continue; const c = classify(el.fields, e.dict, [...others, rule], e.settings); if (c.primary !== cur.node) out.push({ elementId: el.id, documentId: el.documentId, text: textOf(el.fields), confirmed: names.get(cur.node)!, after: c.primary === null ? `Pendente: ${c.reason}` : names.get(c.primary)! }); }
  return out;
}
