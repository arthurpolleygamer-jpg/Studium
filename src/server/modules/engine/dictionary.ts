/** Dicionário curricular e regras: quem usa, quem confere e quem ativa. Termo em rascunho nunca classifica sozinho. */
import fs from 'node:fs';
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Actor } from '../cms/revisions';
import { harmOf, type Harm } from './impact';
import { recordChange } from './history';
import { classify, termKey, type Rule, type Settings, type TermKind } from './classify';
import { getSettings, listRules, loadEngine, type RuleRow } from './knowledge';
import { classifiableElements } from './classifiable';

const need = (a: Actor, p: 'structure:manage' | 'content:review') => { if (!can(a.role, p)) throw forbidden('Você não tem permissão para esta ação.'); };
const now = () => new Date().toISOString();
const KINDS: TermKind[] = ['keyword', 'synonym', 'expression', 'ambiguous', 'exclusion'];

/** Carrega os rascunhos do arquivo. Idempotente; nunca altera nem ressuscita termo já existente no banco. */
export function loadDraftTerms(db: Db, file: string): number {
  if (!fs.existsSync(file)) return 0; const node = db.prepare('SELECT id FROM topics WHERE slug = ?'); let n = 0;
  const ins = db.prepare("INSERT OR IGNORE INTO curriculum_terms (node_id, kind, term, term_key) VALUES (?, ?, ?, ?)");
  transaction(db, () => { for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const f = line.split('|'); const t = node.get(f[0] ?? '') as { id: number } | undefined; if (!t) continue; KINDS.forEach((k, i) => { for (const term of (f[i + 2] ?? '').split(';').map((x) => x.trim()).filter((x) => x.length >= 2)) if (termKey(term)) n += Number(ins.run(t.id, k, term, termKey(term)).changes); }); } });
  if (n) recordChange(db, null, { kind: 'term', action: 'load', after: { terms: n }, note: 'Rascunhos carregados do arquivo. Nenhum vale antes de ser conferido.' });
  return n;
}

export function saveSettings(db: Db, actor: Actor, s: Settings): Settings {
  need(actor, 'structure:manage'); const up = db.prepare('UPDATE engine_settings SET value = ?, updated_by = ?, updated_at = ? WHERE key = ?');
  transaction(db, () => { const before = getSettings(db); up.run(s.minScore, actor.id, now(), 'min_score'); up.run(s.margin, actor.id, now(), 'margin'); recordChange(db, actor, { kind: 'settings', action: 'update', before, after: s }); recordAudit(db, { actor, action: 'engine.settings', detail: { before, after: s } }); }); return getSettings(db);
}

export interface TermRow { id: number; kind: TermKind; term: string; status: 'draft' | 'approved' }
export interface TopicTerms { nodeId: number; name: string; subject: string; subjectId: number; terms: TermRow[]; approved: number; draft: number }
export function listDictionary(db: Db, subjectId?: number): TopicTerms[] {
  const topics = db.prepare("SELECT t.id, t.name, s.name subject, s.id sid FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE (? IS NULL OR s.id = ?) ORDER BY s.name, t.position, t.id").all(subjectId ?? null, subjectId ?? null) as { id: number; name: string; subject: string; sid: number }[];
  const by = new Map<number, TermRow[]>(); for (const t of db.prepare("SELECT id, node_id, kind, term, status FROM curriculum_terms WHERE status <> 'removed' ORDER BY id").all() as unknown as (TermRow & { node_id: number })[]) (by.get(t.node_id) ?? by.set(t.node_id, []).get(t.node_id)!).push({ id: t.id, kind: t.kind, term: t.term, status: t.status });
  return topics.map((t) => { const terms = by.get(t.id) ?? []; const approved = terms.filter((x) => x.status === 'approved').length; return { nodeId: t.id, name: t.name, subject: t.subject, subjectId: t.sid, terms, approved, draft: terms.length - approved }; });
}
const topic = (db: Db, id: number) => { if (!db.prepare('SELECT 1 FROM topics WHERE id = ?').get(id)) throw notFound('Assunto não encontrado.'); };
/** Uma pessoa conferiu os termos: só estes (os que ela viu) passam a valer. */
export function approveTerms(db: Db, actor: Actor, nodeId: number, ids: number[]): number {
  need(actor, 'content:review'); topic(db, nodeId);
  return transaction(db, () => { const up = db.prepare("UPDATE curriculum_terms SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND node_id = ? AND status = 'draft'"); const done = ids.filter((id) => Number(up.run(actor.id, now(), id, nodeId).changes) > 0); const n = done.length; if (n) recordChange(db, actor, { kind: 'term', action: 'approve', nodeId, after: { terms: done.map((id) => (db.prepare('SELECT term t FROM curriculum_terms WHERE id = ?').get(id) as { t: string }).t) } }); recordAudit(db, { actor, action: 'terms.approve', targetType: 'topic', targetId: nodeId, detail: { terms: n } }); return n; });
}
/** Termo escrito por quem confere já entra conferido. */
export function addTerm(db: Db, actor: Actor, nodeId: number, kind: TermKind, term: string): void {
  need(actor, 'content:review'); topic(db, nodeId); const t = term.trim(); const key = termKey(t); if (!key) throw new HttpError(400, 'invalid_term', 'Escreva uma palavra ou expressão.');
  transaction(db, () => {
    const old = db.prepare('SELECT id, status FROM curriculum_terms WHERE node_id = ? AND kind = ? AND term_key = ?').get(nodeId, kind, key) as { id: number; status: string } | undefined; if (old && old.status !== 'removed') throw conflict('term_exists', 'Este termo já está neste assunto.');
    if (old) db.prepare("UPDATE curriculum_terms SET status = 'approved', term = ?, origin = 'human', approved_by = ?, approved_at = ? WHERE id = ?").run(t, actor.id, now(), old.id);
    else db.prepare("INSERT INTO curriculum_terms (node_id, kind, term, term_key, status, origin, approved_by, approved_at) VALUES (?, ?, ?, ?, 'approved', 'human', ?, ?)").run(nodeId, kind, t, key, actor.id, now());
    recordChange(db, actor, { kind: 'term', action: 'add', nodeId, after: { kind, term: t } });
    recordAudit(db, { actor, action: 'terms.add', targetType: 'topic', targetId: nodeId, detail: { kind, term: t } });
  });
}
export function removeTerm(db: Db, actor: Actor, id: number): void {
  need(actor, 'content:review'); transaction(db, () => { const t = db.prepare("SELECT node_id, kind, term, status FROM curriculum_terms WHERE id = ? AND status <> 'removed'").get(id) as { node_id: number; kind: string; term: string; status: string } | undefined; if (!t) throw notFound('Termo não encontrado.'); db.prepare("UPDATE curriculum_terms SET status = 'removed' WHERE id = ?").run(id); recordChange(db, actor, { kind: 'term', action: 'remove', targetId: id, nodeId: t.node_id, before: { kind: t.kind, term: t.term, status: t.status } }); recordAudit(db, { actor, action: 'terms.remove', targetType: 'topic', targetId: t.node_id, detail: { term: t.term } }); });
}

// ---- regras
const getRule = (db: Db, id: number): RuleRow => { const r = listRules(db).find((x) => x.id === id); if (!r) throw notFound('Regra não encontrada.'); return r; };
export type RuleInput = Omit<Rule, 'id'>;
export function saveRule(db: Db, actor: Actor, id: number | null, r: RuleInput): RuleRow {
  need(actor, 'structure:manage'); topic(db, r.nodeId); const clean = (l: string[]) => [...new Set(l.map((x) => x.trim()).filter((x) => termKey(x)))]; const all = clean(r.allOf); const any = clean(r.anyOf); const none = clean(r.noneOf);
  if (!all.length && !any.length) throw new HttpError(400, 'empty_rule', 'A regra precisa de ao menos um termo que apareça no texto.');
  return transaction(db, () => {
    const before = id === null ? null : getRule(db, id); const vals = [r.nodeId, r.name.trim(), JSON.stringify(all), JSON.stringify(any), JSON.stringify(none), r.weight] as const; let rid = id;
    if (id === null) rid = Number(db.prepare('INSERT INTO classification_rules (node_id, name, all_of, any_of, none_of, weight, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...vals, actor.id, now()).lastInsertRowid);
    else { getRule(db, id); db.prepare("UPDATE classification_rules SET node_id = ?, name = ?, all_of = ?, any_of = ?, none_of = ?, weight = ?, version = version + 1, status = 'draft' WHERE id = ?").run(...vals, id); } // mudou → volta a rascunho e precisa ser testada de novo
    recordChange(db, actor, { kind: 'rule', action: id === null ? 'create' : 'update', targetId: rid!, nodeId: r.nodeId, before, after: getRule(db, rid!) });
    recordAudit(db, { actor, action: 'rule.save', targetType: 'rule', targetId: rid! }); return getRule(db, rid!);
  });
}
export interface RuleEffect { total: number; changed: { elementId: number; documentId: number; text: string; before: string; after: string }[]; /** classificações confirmadas por pessoas que a regra estragaria */ harm: Harm[] }
/** Mostra o que mudaria nos materiais já importados. Não grava nenhuma classificação. */
export function testRule(db: Db, actor: Actor, id: number): RuleEffect {
  need(actor, 'structure:manage'); const rule = getRule(db, id); const e = loadEngine(db); const others = e.rules.filter((r) => r.id !== id); const names = new Map((db.prepare('SELECT id, name FROM curriculum_nodes').all() as { id: number; name: string }[]).map((n) => [n.id, n.name]));
  const label = (c: { primary: number | null; reason: string }) => (c.primary ? names.get(c.primary)! : `Pendente: ${c.reason}`); const changed: RuleEffect['changed'] = []; const els = classifiableElements(db);
  for (const el of els) { const a = label(classify(el.fields, e.dict, others, e.settings)); const b = label(classify(el.fields, e.dict, [...others, rule], e.settings)); if (a !== b) changed.push({ elementId: el.id, documentId: el.documentId, text: (el.fields.find((f) => f.where !== 'título')?.text ?? '').slice(0, 140), before: a, after: b }); }
  const harm = harmOf(db, rule, others); db.prepare('UPDATE classification_rules SET tested_version = version, tested_harm = ? WHERE id = ?').run(harm.length, id); return { harm: harm.slice(0, 50), total: els.length, changed: changed.slice(0, 100) };
}
export function setRuleStatus(db: Db, actor: Actor, id: number, status: 'active' | 'draft' | 'retired', acceptHarm = false): void {
  need(actor, 'structure:manage'); transaction(db, () => { const r = getRule(db, id); if (status === 'active' && r.testedVersion !== r.version) throw conflict('rule_not_tested', 'Veja o efeito desta versão da regra antes de ativar.'); const harm = status === 'active' ? harmOf(db, r, loadEngine(db).rules.filter((x) => x.id !== id)).length : 0; if (harm && !acceptHarm) throw conflict('rule_harms', `Esta regra estraga ${harm} classificação(ões) que uma pessoa confirmou. Ajuste a regra, ou confirme que quer ativar mesmo assim.`); recordChange(db, actor, { kind: 'rule', action: status, targetId: id, nodeId: r.nodeId, before: { status: r.status }, after: { status, version: r.version }, note: harm ? `Ativada apesar de estragar ${harm} classificação(ões) confirmada(s).` : '' }); db.prepare('UPDATE classification_rules SET status = ?, activated_by = CASE WHEN ? = \'active\' THEN ? ELSE activated_by END WHERE id = ?').run(status, status, actor.id, id); recordAudit(db, { actor, action: 'rule.status', targetType: 'rule', targetId: id, detail: { status } }); });
}
