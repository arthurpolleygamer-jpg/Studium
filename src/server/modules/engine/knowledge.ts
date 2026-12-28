/** O que o motor sabe agora: dicionário, regras ativas e ajustes. Só leitura; quem muda é dictionary.ts. */
import type { Db } from '../../db/connection';
import { Dictionary, type Rule, type Settings, type Term, type TermKind } from './classify';

export function loadEngine(db: Db): { dict: Dictionary; rules: Rule[]; settings: Settings; subjectOf: Map<number, number | null> } {
  const terms = (db.prepare("SELECT t.node_id, t.kind, t.term, t.status FROM curriculum_terms t JOIN curriculum_nodes n ON n.id = t.node_id WHERE t.status <> 'removed' AND n.status <> 'archived' ORDER BY t.id").all() as { node_id: number; kind: TermKind; term: string; status: string }[]).map((t): Term => ({ nodeId: t.node_id, kind: t.kind, term: t.term, approved: t.status === 'approved' }));
  return { dict: new Dictionary(terms), rules: listRules(db).filter((r) => r.status === 'active'), settings: getSettings(db), subjectOf: new Map((db.prepare('SELECT id, subject_id s FROM curriculum_nodes').all() as { id: number; s: number | null }[]).map((n) => [n.id, n.s])) };
}
export function getSettings(db: Db): Settings { const m = new Map((db.prepare('SELECT key, value FROM engine_settings').all() as { key: string; value: number }[]).map((r) => [r.key, r.value])); return { minScore: m.get('min_score') ?? 4, margin: m.get('margin') ?? 0.25 }; }
export interface RuleRow extends Rule { status: 'draft' | 'active' | 'retired'; version: number; testedVersion: number | null; testedHarm: number | null; nodeName: string }
export function listRules(db: Db): RuleRow[] {
  return (db.prepare("SELECT r.*, n.name node_name FROM classification_rules r JOIN curriculum_nodes n ON n.id = r.node_id WHERE r.status <> 'retired' ORDER BY r.id").all() as Record<string, any>[]).map((r) => ({ id: r['id'], nodeId: r['node_id'], name: r['name'], allOf: JSON.parse(r['all_of']), anyOf: JSON.parse(r['any_of']), noneOf: JSON.parse(r['none_of']), weight: r['weight'], status: r['status'], version: r['version'], testedVersion: r['tested_version'], testedHarm: r['tested_harm'], nodeName: r['node_name'] }));
}
