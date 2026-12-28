/** Histórico do motor: versões de processamento, mudanças de regra e dicionário, e o que cada pessoa fez em cada item. Só acrescenta. */
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Db } from '../../db/connection';
import { notFound } from '../../http/errors';
import type { Actor } from '../cms/revisions';
import type { Evidence } from './classify';
import { ENGINE_VERSION } from './version';
import type { QuestionContent, SectionContent } from './types';

export type RunMode = 'full' | 'structure' | 'classify';
export const knowledgeVersion = (db: Db): number => (db.prepare('SELECT MAX(id) v FROM engine_changes').get() as { v: number }).v;
const curriculumVersion = (db: Db): number => (db.prepare('SELECT COUNT(*) v FROM curriculum_node_versions').get() as { v: number }).v;

export function recordChange(db: Db, actor: Actor | null, c: { kind: 'term' | 'rule' | 'settings'; action: string; targetId?: number | null; nodeId?: number | null; before?: unknown; after?: unknown; note?: string }): void {
  const j = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));
  db.prepare('INSERT INTO engine_changes (kind, action, target_id, node_id, before, after, note, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(c.kind, c.action, c.targetId ?? null, c.nodeId ?? null, j(c.before), j(c.after), c.note ?? '', actor?.id ?? null);
}
export interface Change { id: number; kind: string; action: string; targetId: number | null; nodeId: number | null; node: string | null; before: unknown; after: unknown; note: string; actor: string | null; at: string }
export function listChanges(db: Db, nodeId: number | null, limit = 100): Change[] {
  return (db.prepare('SELECT c.*, n.name node, u.name actor FROM engine_changes c LEFT JOIN curriculum_nodes n ON n.id = c.node_id LEFT JOIN users u ON u.id = c.actor_id WHERE (? IS NULL OR c.node_id = ? OR c.kind = \'settings\') ORDER BY c.id DESC LIMIT ?').all(nodeId, nodeId, limit) as Record<string, any>[])
    .map((r) => ({ id: r['id'], kind: r['kind'], action: r['action'], targetId: r['target_id'], nodeId: r['node_id'], node: r['node'], before: r['before'] ? JSON.parse(r['before']) : null, after: r['after'] ? JSON.parse(r['after']) : null, note: r['note'], actor: r['actor'], at: r['at'] }));
}

// ---- versões de processamento
export interface SnapItem { id: number; kind: 'question' | 'section'; first: number; last: number; page: number | null; data: QuestionContent | SectionContent; edited: boolean; status: string; classStatus: string; classReason: string; flags: string[]; nodes: { nodeId: number; name: string; role: string; origin: string; score: number; evidence: Evidence[] }[]; duplicates: { match: string; score: number; other: string; decision: string | null }[]; fingerprint: string }
export interface Snapshot { blocks: { type: string; page: number | null; raw: string }[]; items: SnapItem[] }
export function snapshot(db: Db, documentId: number): Snapshot {
  const nodes = new Map<number, SnapItem['nodes']>(); for (const n of db.prepare('SELECT n.*, c.name FROM element_nodes n JOIN document_elements e ON e.id = n.element_id JOIN curriculum_nodes c ON c.id = n.node_id WHERE e.document_id = ? ORDER BY n.score DESC, n.node_id').all(documentId) as Record<string, any>[]) (nodes.get(n['element_id']) ?? nodes.set(n['element_id'], []).get(n['element_id'])!).push({ nodeId: n['node_id'], name: n['name'], role: n['role'], origin: n['origin'], score: n['score'], evidence: JSON.parse(n['evidence']) });
  const dups = new Map<number, SnapItem['duplicates']>(); for (const d of db.prepare('SELECT d.* FROM element_duplicates d JOIN document_elements e ON e.id = d.element_id WHERE e.document_id = ? ORDER BY d.id').all(documentId) as Record<string, any>[]) (dups.get(d['element_id']) ?? dups.set(d['element_id'], []).get(d['element_id'])!).push({ match: d['match'], score: d['score'], other: `${d['other_kind']}:${d['other_id']}`, decision: d['decision'] });
  return {
    blocks: (db.prepare('SELECT block_type t, page_number p, raw_text r FROM document_blocks WHERE document_id = ? ORDER BY sequence').all(documentId) as { t: string; p: number | null; r: string }[]).map((b) => ({ type: b.t, page: b.p, raw: b.r })),
    items: (db.prepare('SELECT * FROM document_elements WHERE document_id = ? ORDER BY first_seq, id').all(documentId) as Record<string, any>[]).map((e) => ({ id: e['id'], kind: e['kind'], first: e['first_seq'], last: e['last_seq'], page: e['page_number'], data: JSON.parse(e['edited'] ?? e['recognized']), edited: e['edited'] !== null, status: e['status'], classStatus: e['class_status'], classReason: e['class_reason'], flags: (JSON.parse(e['flags']) as { message: string }[]).map((f) => f.message), nodes: nodes.get(e['id']) ?? [], duplicates: dups.get(e['id']) ?? [], fingerprint: e['fingerprint'] })),
  };
}
const pack = (s: Snapshot): Uint8Array => gzipSync(JSON.stringify(s)); const unpack = (b: Uint8Array | null): Snapshot | null => (b ? (JSON.parse(gunzipSync(b).toString('utf8')) as Snapshot) : null);

export function startRun(db: Db, documentId: number, mode: RunMode, by: number | null): number {
  const n = (db.prepare('SELECT COALESCE(MAX(number), 0) + 1 n FROM processing_runs WHERE document_id = ?').get(documentId) as { n: number }).n; const s = snapshot(db, documentId);
  return Number(db.prepare('INSERT INTO processing_runs (document_id, number, mode, engine_version, knowledge_version, curriculum_version, requested_by, started_at, before) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(documentId, n, mode, ENGINE_VERSION, knowledgeVersion(db), curriculumVersion(db), by, new Date().toISOString(), s.items.length ? pack(s) : null).lastInsertRowid);
}
/** O processamento em aberto do documento; cria um se ele entrou na fila sem pedido (ex.: migração). */
export function openRun(db: Db, documentId: number): number { const r = db.prepare("SELECT id FROM processing_runs WHERE document_id = ? AND status = 'running' ORDER BY id DESC LIMIT 1").get(documentId) as { id: number } | undefined; return r?.id ?? startRun(db, documentId, 'full', null); }
/** As versões gravadas são as do FIM: é com elas que o resultado foi calculado, mesmo que algo tenha mudado enquanto o documento esperava na fila. */
export function finishRun(db: Db, runId: number, documentId: number, error: string | null): void {
  db.prepare('UPDATE processing_runs SET engine_version = ?, knowledge_version = ?, curriculum_version = ?, result = ?, finished_at = ?, error = ?, status = ? WHERE id = ?').run(ENGINE_VERSION, knowledgeVersion(db), curriculumVersion(db), error ? null : pack(snapshot(db, documentId)), new Date().toISOString(), error, error ? 'failed' : 'done', runId);
}
export interface RunSummary { id: number; number: number; mode: RunMode; engineVersion: string; knowledgeVersion: number; curriculumVersion: number; by: string | null; startedAt: string; finishedAt: string | null; status: string; error: string | null }
const RUN = 'SELECT r.id, r.number, r.mode, r.engine_version, r.knowledge_version, r.curriculum_version, u.name by_name, r.started_at, r.finished_at, r.status, r.error FROM processing_runs r LEFT JOIN users u ON u.id = r.requested_by';
const toRun = (r: Record<string, any>): RunSummary => ({ id: r['id'], number: r['number'], mode: r['mode'], engineVersion: r['engine_version'], knowledgeVersion: r['knowledge_version'], curriculumVersion: r['curriculum_version'], by: r['by_name'], startedAt: r['started_at'], finishedAt: r['finished_at'], status: r['status'], error: r['error'] });
export const listRuns = (db: Db, documentId: number): RunSummary[] => (db.prepare(`${RUN} WHERE r.document_id = ? ORDER BY r.number DESC`).all(documentId) as Record<string, any>[]).map(toRun);

export interface ItemDiff { change: 'added' | 'removed' | 'text' | 'class' | 'both'; label: string; before: ItemView | null; after: ItemView | null }
export interface ItemView { text: string; topic: string | null; classStatus: string; key: string | null; reason: string }
const titleOf = (i: SnapItem) => (i.kind === 'question' ? `Questão ${(i.data as QuestionContent).number ?? 's/ número'}` : (i.data as SectionContent).title || 'Trecho sem título');
const view = (i: SnapItem): ItemView => { const q = i.data as QuestionContent; const s = i.data as SectionContent; return { text: i.kind === 'question' ? [q.statement, ...q.options.map((o) => `${o.label}) ${o.text}`)].join('\n') : s.parts.map((p) => p.text).join('\n'), topic: i.nodes.find((n) => n.role === 'primary')?.name ?? null, classStatus: i.classStatus, key: i.kind === 'question' && q.correct !== null ? q.options[q.correct]?.label ?? null : null, reason: i.classReason }; };
/** Compara dois resultados. Mesmo item = mesmo id, ou (itens recriados) mesmo texto, ou mesmo ponto de partida no documento. */
export function diffSnapshots(a: Snapshot | null, b: Snapshot | null): ItemDiff[] {
  const left = [...(a?.items ?? [])]; const out: ItemDiff[] = []; const take = (f: (x: SnapItem) => boolean) => { const i = left.findIndex(f); return i < 0 ? null : left.splice(i, 1)[0]!; }; const pairs: [SnapItem | null, SnapItem][] = []; let rest = [...(b?.items ?? [])];
  for (const same of [(x: SnapItem, y: SnapItem) => x.id === y.id, (x: SnapItem, y: SnapItem) => x.kind === y.kind && x.fingerprint === y.fingerprint, (x: SnapItem, y: SnapItem) => x.kind === y.kind && x.first === y.first]) rest = rest.filter((y) => { const x = take((z) => same(z, y)); if (x) pairs.push([x, y]); return !x; });
  rest.forEach((y) => pairs.push([null, y])); pairs.sort((p, q) => p[1].first - q[1].first);
  for (const [x, y] of pairs) { if (!x) { out.push({ change: 'added', label: titleOf(y), before: null, after: view(y) }); continue; } const v = view(x); const w = view(y); const t = v.text !== w.text || v.key !== w.key; const c = v.topic !== w.topic || v.classStatus !== w.classStatus; if (t || c) out.push({ change: t && c ? 'both' : t ? 'text' : 'class', label: titleOf(y), before: v, after: w }); }
  left.forEach((x) => out.push({ change: 'removed', label: titleOf(x), before: view(x), after: null })); return out;
}
export interface RunDetail { run: RunSummary; diff: ItemDiff[]; items: (ItemView & { label: string; status: string; candidates: { name: string; role: string; score: number; terms: string[] }[] })[] }
export function getRun(db: Db, documentId: number, number: number): RunDetail {
  const r = db.prepare(`${RUN} WHERE r.document_id = ? AND r.number = ?`).get(documentId, number) as Record<string, any> | undefined; if (!r) throw notFound('Processamento não encontrado.'); const b = db.prepare('SELECT before, result FROM processing_runs WHERE id = ?').get(r['id']) as { before: Uint8Array | null; result: Uint8Array | null }; const after = unpack(b.result);
  return { run: toRun(r), diff: after ? diffSnapshots(unpack(b.before), after).filter((d) => b.before !== null || d.change !== 'added') : [], items: (after?.items ?? []).map((i) => ({ ...view(i), label: titleOf(i), status: i.status, candidates: i.nodes.map((n) => ({ name: n.name, role: n.role, score: n.score, terms: n.evidence.map((e) => e.term) })) })) };
}

// ---- histórico de cada item
export function recordEvent(db: Db, actor: Actor | null, documentId: number, elementId: number, action: string, x: { before?: unknown; after?: unknown; note?: string } = {}): void {
  db.prepare('INSERT INTO element_events (document_id, element_id, action, note, before, after, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(documentId, elementId, action, x.note ?? '', x.before === undefined ? null : JSON.stringify(x.before), x.after === undefined ? null : JSON.stringify(x.after), actor?.id ?? null);
}
export interface ElementEvent { id: number; elementId: number; action: string; note: string; before: unknown; after: unknown; actor: string | null; at: string }
/** História do item, incluindo a dos itens de que ele nasceu (separar, unir). */
export function listEvents(db: Db, documentId: number, elementId: number): ElementEvent[] {
  const all = (db.prepare('SELECT e.*, u.name actor FROM element_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.document_id = ? ORDER BY e.id').all(documentId) as Record<string, any>[]).map((r): ElementEvent => ({ id: r['id'], elementId: r['element_id'], action: r['action'], note: r['note'], before: r['before'] ? JSON.parse(r['before']) : null, after: r['after'] ? JSON.parse(r['after']) : null, actor: r['actor'], at: r['at'] }));
  const ids = new Set([elementId]); for (let grew = true; grew;) { grew = false; for (const e of all) if ((e.action === 'split' || e.action === 'merge') && !ids.has(e.elementId) && ((e.after as { into?: number[] } | null)?.into ?? []).some((i) => ids.has(i))) { ids.add(e.elementId); grew = true; } } return all.filter((e) => ids.has(e.elementId)).reverse();
}
