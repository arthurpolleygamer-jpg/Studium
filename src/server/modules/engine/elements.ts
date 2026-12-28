/** Revisão humana dos elementos: corrigir, separar, unir, classificar, decidir duplicidade, aprovar, rejeitar. O original e a leitura do motor ficam guardados. */
import { z } from 'zod';
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import type { Actor } from '../cms/revisions';
import { classifiableElements } from './classifiable';
import type { Evidence } from './classify';
import { editable, getDocument } from './documents';
import { fingerprint, type Match } from './duplicates';
import { recordEvent } from './history';
import { classifyElements, findDuplicates, insertElement, loadBlocks, printOf } from './pipeline';
import { gluedOptions, missingOption, recognizeSpan } from './recognize';
import { PART_TYPES, type Flag, type QuestionContent, type SectionContent } from './types';

const text = (max: number) => z.string().max(max).transform((s) => s.replace(/\r\n?/g, '\n'));
export const questionBody = z.object({
  number: z.string().max(10).nullable(), kind: z.enum(['objective', 'judgment', 'discursive']), support: text(20_000), statement: text(20_000), options: z.array(z.object({ label: z.string().max(3), text: text(5000) }).strict()).max(10),
  correct: z.number().int().min(0).max(9).nullable(), answer: text(20_000), explanation: text(20_000), source: text(300), leftover: text(20_000),
}).strict();
export const sectionBody = z.object({ title: text(200), path: z.array(z.string().max(300)).max(10), parts: z.array(z.object({ type: z.enum(PART_TYPES), text: text(20_000) }).strict()).max(500) }).strict();

export type Stage = 'auto_classified' | 'awaiting_review' | 'reviewed' | 'approved' | 'in_cms' | 'published' | 'returned' | 'rejected';
export interface NodeLink { nodeId: number; name: string; path: string; role: 'primary' | 'secondary' | 'candidate' | 'eliminated'; origin: 'engine' | 'human'; score: number; evidence: Evidence[] }
export interface Duplicate { id: number; kind: 'element' | 'question' | 'lesson' | 'revision'; otherId: number; documentId: number | null; match: Match; score: number; note: string; text: string; decision: 'same' | 'different' | null }
export interface ElementView {
  id: number; documentId: number; kind: 'question' | 'section'; first: number; last: number; page: number | null; path: string[]; data: QuestionContent | SectionContent; edited: boolean; flags: Flag[]; status: 'pending' | 'approved' | 'rejected' | 'sent'; /** onde o item está no caminho até o aluno */ stage: Stage; decidedBy: string | null; decidedAt: string | null; reason: string | null;
  classStatus: 'suggested' | 'pending' | 'confirmed'; classReason: string; nodes: NodeLink[]; duplicates: Duplicate[]; /** o que impede a aprovação */ problems: string[]; revision: { id: number; status: string } | null; version: number;
}

function structural(kind: string, data: QuestionContent | SectionContent): string[] {
  const p: string[] = [];
  if (kind === 'section') { const s = data as SectionContent; if (!s.title.trim()) p.push('Falta o título.'); if (!s.parts.some((x) => x.text.trim())) p.push('O trecho está vazio.'); return p; }
  const q = data as QuestionContent; if (!q.statement.trim()) p.push('Falta o enunciado.');
  if (q.kind === 'objective') {
    if (q.options.length < 2) p.push('Questão objetiva precisa de alternativas.'); if (q.options.some((o) => !o.text.trim())) p.push('Há alternativa vazia.');
    const t = q.options.map((o) => o.text.trim().toLowerCase()).filter(Boolean); if (new Set(t).size !== t.length) p.push('Há alternativas repetidas.'); if (gluedOptions(q)) p.push('Há alternativas coladas umas nas outras.'); if (missingOption(q)) p.push('Parece faltar uma alternativa: confira e salve a correção.');
  }
  if (q.kind !== 'discursive' && (q.correct === null || q.correct >= q.options.length)) p.push('Falta o gabarito.'); if (q.leftover.trim()) p.push('Há texto sem lugar: encaixe-o em algum campo ou apague.');
  return p;
}
interface Row { id: number; document_id: number; kind: 'question' | 'section'; first_seq: number; last_seq: number; page_number: number | null; path: string; recognized: string; edited: string | null; flags: string; status: ElementView['status']; reason: string | null; class_status: ElementView['classStatus']; class_reason: string; revision_id: number | null; version: number; rstatus: string | null; decider: string | null; decided_at: string | null; human: number }

export function listElements(db: Db, actor: Actor, documentId: number, only?: number): ElementView[] {
  getDocument(db, actor, documentId); const rows = db.prepare('SELECT e.*, r.status rstatus, u.name decider FROM document_elements e LEFT JOIN users u ON u.id = e.decided_by LEFT JOIN cms_revisions r ON r.id = e.revision_id WHERE e.document_id = ? AND (? IS NULL OR e.id = ?) ORDER BY e.first_seq, e.id').all(documentId, only ?? null, only ?? null) as unknown as Row[];
  const names = new Map((db.prepare('SELECT id, parent_id p, name, status FROM curriculum_nodes').all() as { id: number; p: number | null; name: string; status: string }[]).map((n) => [n.id, n])); const pathOf = (id: number) => { const out: string[] = []; let c = names.get(id)?.p ?? null; while (c !== null) { const n = names.get(c); if (!n) break; out.unshift(n.name); c = n.p; } return out.join(' › '); };
  const nodes = new Map<number, NodeLink[]>(); for (const n of db.prepare("SELECT n.* FROM element_nodes n JOIN document_elements e ON e.id = n.element_id WHERE e.document_id = ? AND (? IS NULL OR e.id = ?) ORDER BY CASE n.role WHEN 'primary' THEN 0 WHEN 'secondary' THEN 1 WHEN 'candidate' THEN 2 ELSE 3 END, n.score DESC, n.node_id").all(documentId, only ?? null, only ?? null) as Record<string, any>[]) (nodes.get(n['element_id']) ?? nodes.set(n['element_id'], []).get(n['element_id'])!).push({ nodeId: n['node_id'], name: names.get(n['node_id'])!.name, path: pathOf(n['node_id']), role: n['role'], origin: n['origin'], score: n['score'], evidence: JSON.parse(n['evidence']) });
  const dups = new Map<number, Duplicate[]>(); for (const d of db.prepare('SELECT d.* FROM element_duplicates d JOIN document_elements e ON e.id = d.element_id WHERE e.document_id = ? AND (? IS NULL OR e.id = ?) ORDER BY d.score DESC, d.id').all(documentId, only ?? null, only ?? null) as Record<string, any>[]) { const o = other(db, d['other_kind'], d['other_id']); if (o) (dups.get(d['element_id']) ?? dups.set(d['element_id'], []).get(d['element_id'])!).push({ id: d['id'], kind: d['other_kind'], otherId: d['other_id'], documentId: o.documentId, match: d['match'], score: d['score'], note: d['note'], text: o.text.slice(0, 300), decision: d['decision'] }); }
  return rows.map((r) => {
    const data = JSON.parse(r.edited ?? r.recognized) as QuestionContent | SectionContent; const problems = structural(r.kind, data); const ds = dups.get(r.id) ?? []; const ns = nodes.get(r.id) ?? [];
    const main = ns.find((n) => n.role === 'primary'); if (!main) problems.push('Falta escolher o assunto.'); else if (names.get(main.nodeId)!.status === 'archived') problems.push(`O assunto "${main.name}" foi arquivado: escolha outro.`); if (ds.some((d) => (d.match === 'identical' || d.match === 'equivalent') && d.decision === null)) problems.push('Há uma possível duplicata para decidir.'); if (ds.some((d) => d.decision === 'same')) problems.push('Marcado como repetido: rejeite este elemento ou mude a decisão.');
    const stage: Stage = r.status === 'rejected' ? 'rejected' : r.status === 'approved' ? 'approved' : r.status === 'sent' ? (r.rstatus === 'discarded' ? 'returned' : r.rstatus === 'published' || r.rstatus === 'superseded' ? 'published' : 'in_cms') : problems.length || r.class_status === 'pending' ? 'awaiting_review' : r.human ? 'reviewed' : 'auto_classified';
    return { stage, decidedBy: r.decider, decidedAt: r.decided_at, id: r.id, documentId, kind: r.kind, first: r.first_seq, last: r.last_seq, page: r.page_number, path: JSON.parse(r.path), data, edited: r.edited !== null, flags: JSON.parse(r.flags), status: r.status, reason: r.reason, classStatus: r.class_status, classReason: r.class_reason, nodes: ns, duplicates: ds, problems, revision: r.revision_id === null ? null : { id: r.revision_id, status: r.rstatus! }, version: r.version };
  });
}
function other(db: Db, kind: string, id: number): { text: string; documentId: number | null } | null {
  if (kind === 'question') { const q = db.prepare('SELECT prompt t FROM questions WHERE id = ?').get(id) as { t: string } | undefined; return q ? { text: q.t, documentId: null } : null; }
  if (kind === 'lesson') { const l = db.prepare('SELECT title t FROM lessons WHERE id = ?').get(id) as { t: string } | undefined; return l ? { text: l.t, documentId: null } : null; }
  if (kind === 'revision') { const r = db.prepare("SELECT json_extract(data, '$.prompt') t FROM cms_revisions WHERE id = ?").get(id) as { t: string | null } | undefined; return r ? { text: r.t ?? '', documentId: null } : null; }
  const e = db.prepare("SELECT document_id d, kind, COALESCE(edited, recognized) data FROM document_elements WHERE id = ?").get(id) as { d: number; kind: string; data: string } | undefined; if (!e) return null; const x = JSON.parse(e.data); return { documentId: e.d, text: e.kind === 'question' ? x.statement : `${x.title}: ${x.parts[0]?.text ?? ''}` };
}

/** Confere permissão, escopo e se ninguém mexeu no elemento desde que a tela foi aberta. */
function open(db: Db, actor: Actor, id: number, version: number, states: ElementView['status'][] = ['pending']): ElementView {
  const r = db.prepare('SELECT document_id d FROM document_elements WHERE id = ?').get(id) as { d: number } | undefined; if (!r) throw notFound('Elemento não encontrado.'); editable(db, actor, r.d); const e = listElements(db, actor, r.d, id)[0]!;
  if (e.version !== version) throw conflict('stale_version', 'Este elemento mudou enquanto você editava. Recarregue para ver a versão atual.'); if (!states.includes(e.status) && !(e.stage === 'returned' && states.includes('approved'))) throw conflict('wrong_state', e.status === 'sent' ? 'Este elemento já virou rascunho. Continue em Revisões.' : 'Reabra o elemento antes de alterá-lo.'); return e;
}
export const viewElement = (db: Db, actor: Actor, id: number): ElementView => { const r = db.prepare('SELECT document_id d FROM document_elements WHERE id = ?').get(id) as { d: number } | undefined; if (!r) throw notFound('Elemento não encontrado.'); return listElements(db, actor, r.d, id)[0]!; };
const bump = 'version = version + 1, human = 1'; /** Registro geral (quem fez o quê) + história do item (antes e depois). */
const audit = (db: Db, actor: Actor, e: ElementView, action: string, x: { before?: unknown; after?: unknown; note?: string } = {}, detail?: Record<string, unknown>) => { recordEvent(db, actor, e.documentId, e.id, action.replace('element.', ''), x); recordAudit(db, { actor, action, targetType: 'element', targetId: e.id, ...(detail ? { detail } : {}) }); };
const topics = (e: ElementView) => ({ primary: e.nodes.find((n) => n.role === 'primary')?.name ?? null, secondary: e.nodes.filter((n) => n.role === 'secondary').map((n) => n.name) });
export function addNote(db: Db, actor: Actor, id: number, note: string): void { const e = viewElement(db, actor, id); recordEvent(db, actor, e.documentId, id, 'note', { note }); }
const refresh = (db: Db, documentId: number, ids: number[]) => { const set = new Set(ids); classifyElements(db, classifiableElements(db, documentId).filter((c) => set.has(c.id))); findDuplicates(db, documentId, set); };

export function editElement(db: Db, actor: Actor, id: number, version: number, body: unknown): ElementView {
  const e = open(db, actor, id, version); const r = (e.kind === 'question' ? questionBody : sectionBody).safeParse(body); if (!r.success) throw new HttpError(400, 'invalid_element', 'Dados inválidos.', r.error.issues.slice(0, 10).map((i) => ({ field: i.path.join('.'), message: i.message })));
  const data = r.data as QuestionContent | SectionContent; if (e.kind === 'question') (data as QuestionContent).options.forEach((o, i) => { if ((data as QuestionContent).kind === 'objective') o.label = String.fromCharCode(65 + i); });
  transaction(db, () => { db.prepare(`UPDATE document_elements SET edited = ?, edited_by = ?, fingerprint = ?, ${bump} WHERE id = ?`).run(JSON.stringify(data), actor.id, fingerprint(printOf('', e.kind, data)), id); refresh(db, e.documentId, [id]); audit(db, actor, e, 'element.edit', { before: e.data, after: data }); }); return viewElement(db, actor, id);
}
/** Volta ao que o motor leu. */
export function restoreElement(db: Db, actor: Actor, id: number, version: number): ElementView {
  const e = open(db, actor, id, version); transaction(db, () => { const d = JSON.parse((db.prepare('SELECT recognized r FROM document_elements WHERE id = ?').get(id) as { r: string }).r); db.prepare(`UPDATE document_elements SET edited = NULL, edited_by = NULL, fingerprint = ?, ${bump} WHERE id = ?`).run(fingerprint(printOf('', e.kind, d)), id); refresh(db, e.documentId, [id]); audit(db, actor, e, 'element.restore', { before: e.data, after: d }); }); return viewElement(db, actor, id);
}

/** Separa em dois no bloco `at` (que passa a abrir o segundo). As duas partes são relidas do documento. */
export function splitElement(db: Db, actor: Actor, id: number, version: number, at: number): number[] {
  const e = open(db, actor, id, version); if (e.edited) throw conflict('edited', 'Este elemento já foi corrigido à mão, e separar relê o documento. Desfaça as correções antes, ou edite os textos diretamente.'); if (at <= e.first || at > e.last) throw new HttpError(400, 'invalid_split', 'Escolha um ponto dentro do elemento.');
  return transaction(db, () => {
    const ids: number[] = [];
    if (e.kind === 'question') for (const [a, b] of [[e.first, at - 1], [at, e.last]] as const) { const blocks = loadBlocks(db, e.documentId, a, b); const r = recognizeSpan(blocks); ids.push(insertElement(db, e.documentId, { kind: 'question', first: a, last: b, page: blocks[0]!.page, path: e.path, flags: r.flags, data: r.data }, 1)); }
    else {
      const s = e.data as SectionContent; const blocks = loadBlocks(db, e.documentId, e.first, e.last).filter((b) => (PART_TYPES as readonly string[]).includes(b.type) && b.parent === (loadBlocks(db, e.documentId, e.first, e.first)[0]!.type === 'heading' ? e.first : b.parent)); const parts = (f: (n: number) => boolean) => blocks.filter((b) => f(b.sequence)).map((b) => ({ type: b.type as SectionContent['parts'][number]['type'], text: b.text })); const p1 = parts((n) => n < at); const p2 = parts((n) => n >= at);
      if (!p1.length || !p2.length) throw new HttpError(400, 'invalid_split', 'Uma das partes ficaria vazia.'); ids.push(insertElement(db, e.documentId, { kind: 'section', first: e.first, last: at - 1, page: e.page, path: e.path, flags: [], data: { ...s, parts: p1 } }, 1), insertElement(db, e.documentId, { kind: 'section', first: at, last: e.last, page: blocks.find((b) => b.sequence >= at)?.page ?? null, path: e.path, flags: [], data: { ...s, title: `${s.title} (continuação)`, parts: p2 } }, 1));
    }
    db.prepare('DELETE FROM document_elements WHERE id = ?').run(id); refresh(db, e.documentId, ids); audit(db, actor, e, 'element.split', { before: e.data, after: { into: ids } }, { into: ids }); return ids;
  });
}
/** Une com o próximo elemento do mesmo tipo. Questões: o texto do documento é relido como uma só. */
export function mergeElements(db: Db, actor: Actor, id: number, version: number, withId: number, withVersion: number): number {
  const a = open(db, actor, id, version); const b = open(db, actor, withId, withVersion); if (id === withId || a.documentId !== b.documentId || a.kind !== b.kind) throw new HttpError(400, 'invalid_merge', 'Só dá para unir elementos do mesmo tipo e do mesmo material.'); if (a.edited || b.edited) throw conflict('edited', 'Um dos elementos já foi corrigido à mão, e unir relê o documento. Desfaça as correções antes.');
  const [x, y] = a.first <= b.first ? [a, b] : [b, a]; const mid = listElements(db, actor, a.documentId).filter((e) => e.kind === a.kind && e.first > x.first && e.first < y.first); if (mid.length) throw conflict('not_adjacent', 'Há outro elemento entre os dois.');
  return transaction(db, () => {
    let nid: number;
    if (a.kind === 'question') { const blocks = [...loadBlocks(db, a.documentId, x.first, x.last), ...loadBlocks(db, a.documentId, y.first, y.last)]; const r = recognizeSpan(blocks); r.data.support ||= (x.data as QuestionContent).support; nid = insertElement(db, a.documentId, { kind: 'question', first: x.first, last: y.last, page: x.page, path: x.path, flags: r.flags, data: r.data }, 1); }
    else { const sx = x.data as SectionContent; const sy = y.data as SectionContent; nid = insertElement(db, a.documentId, { kind: 'section', first: x.first, last: Math.max(x.last, y.last), page: x.page, path: x.path, flags: x.flags, data: { ...sx, parts: [...sx.parts, ...sy.parts] } }, 1); }
    db.prepare('DELETE FROM document_elements WHERE id IN (?, ?)').run(x.id, y.id); refresh(db, a.documentId, [nid]); for (const p of [x, y]) audit(db, actor, p, 'element.merge', { before: p.data, after: { into: [nid] } }, { into: nid }); return nid;
  });
}

export function setClassification(db: Db, actor: Actor, id: number, version: number, primary: number, secondary: number[]): ElementView {
  const e = open(db, actor, id, version); const all = [...new Set([primary, ...secondary])]; const leaf = db.prepare("SELECT 1 FROM curriculum_nodes n WHERE n.id = ? AND n.status <> 'archived' AND NOT EXISTS (SELECT 1 FROM curriculum_nodes c WHERE c.parent_id = n.id)"); for (const n of all) if (!leaf.get(n)) throw new HttpError(400, 'invalid_node', 'Escolha um assunto do último nível da árvore.');
  transaction(db, () => { db.prepare("UPDATE element_nodes SET role = 'candidate' WHERE element_id = ? AND role IN ('primary', 'secondary')").run(id); const up = db.prepare("INSERT INTO element_nodes (element_id, node_id, role, origin) VALUES (?, ?, ?, 'human') ON CONFLICT (element_id, node_id) DO UPDATE SET role = excluded.role, origin = 'human'"); for (const n of all) up.run(id, n, n === primary ? 'primary' : 'secondary'); db.prepare(`UPDATE document_elements SET class_status = 'confirmed', class_reason = '', ${bump} WHERE id = ?`).run(id); const name = (n: number) => (db.prepare('SELECT name FROM curriculum_nodes WHERE id = ?').get(n) as { name: string }).name; audit(db, actor, e, 'element.classify', { before: { ...topics(e), status: e.classStatus }, after: { primary: name(primary), secondary: all.filter((n) => n !== primary).map(name), status: 'confirmed' } }, { primary, secondary: all.filter((n) => n !== primary) }); }); return viewElement(db, actor, id);
}
export function decideDuplicate(db: Db, actor: Actor, id: number, version: number, dupId: number, decision: 'same' | 'different' | null): ElementView {
  const e = open(db, actor, id, version); transaction(db, () => { const n = db.prepare('UPDATE element_duplicates SET decision = ?, decided_by = ? WHERE id = ? AND element_id = ?').run(decision, actor.id, dupId, id).changes; if (!n) throw notFound('Comparação não encontrada.'); db.prepare(`UPDATE document_elements SET ${bump} WHERE id = ?`).run(id); const d = e.duplicates.find((x) => x.id === dupId); audit(db, actor, e, 'element.duplicate', { before: { decision: d?.decision ?? null }, after: { decision, other: d ? `${d.kind} ${d.otherId}` : null } }, { decision }); }); return viewElement(db, actor, id);
}
export function decideElement(db: Db, actor: Actor, id: number, version: number, action: 'approve' | 'reject' | 'reopen', reason = ''): ElementView {
  const e = open(db, actor, id, version, action === 'reopen' ? ['approved', 'rejected'] : ['pending']); if (action === 'approve' && e.problems.length) throw conflict('not_ready', e.problems.join(' ')); if (action === 'reject' && !reason.trim()) throw new HttpError(400, 'reason_required', 'Diga por que o elemento foi rejeitado.');
  transaction(db, () => {
    db.prepare(`UPDATE document_elements SET status = ?, reason = ?, decided_by = ?, decided_at = ?, ${bump} WHERE id = ?`).run(action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'pending', action === 'reject' ? reason.trim().slice(0, 300) : null, actor.id, new Date().toISOString(), id);
    if (action === 'approve') db.prepare("UPDATE document_elements SET class_status = 'confirmed' WHERE id = ?").run(id); if (action === 'reopen') db.prepare('UPDATE document_elements SET revision_id = NULL WHERE id = ?').run(id); audit(db, actor, e, `element.${action}`, { before: { status: e.status, revision: e.revision?.id ?? null }, after: { status: action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'pending', ...(action === 'approve' ? topics(e) : {}) }, note: action === 'reject' ? reason.trim() : '' });
  }); return viewElement(db, actor, id);
}
export const elementDocument = (db: Db, id: number): number => (db.prepare('SELECT document_id d FROM document_elements WHERE id = ?').get(id) as { d: number } | undefined)?.d ?? 0;
