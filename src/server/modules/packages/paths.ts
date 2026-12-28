/**
 * Trilha do pacote → trilha de um objetivo. Só sobre lições JÁ publicadas, e pela mesma função que grava qualquer trilha (com versão e auditoria).
 * merge: entra na trilha atual, na ordem do pacote, sem tirar nada. replace: vira a trilha do objetivo; a anterior fica arquivada.
 * As duas podem ser desfeitas enquanto ninguém mexer na trilha depois.
 */
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { need, type Actor } from '../curriculum/nodes';
import { getPath, getPlan, publishedPathId, savePlanIn, validatePlan, type PlanSection, type PlanStage } from '../curriculum/paths';
import type { CheckedPackage } from './check';
import { resolveTopics } from './plan';
import type { LearningPathItem } from './schema';

export interface PathView { contentId: string; title: string; description: string; stages: { topic: string | null; items: { title: string; required: boolean; ready: boolean }[] }[]; /** o que impede aplicar agora */ missing: string[]; applied: { id: number; goalId: number; goal: string; mode: 'merge' | 'replace'; at: string; canUndo: boolean } | null }
interface Applied { id: number; goal_id: number; goal: string; path_id: number; mode: 'merge' | 'replace'; path_version: number; previous_path_id: number | null; previous_plan: string | null; applied_at: string }
const lastApplied = (db: Db, ref: number, cid: string): Applied | undefined => db.prepare('SELECT a.*, g.name goal FROM package_paths a JOIN goals g ON g.id = a.goal_id WHERE a.package_ref = ? AND a.content_id = ? AND a.undone_at IS NULL ORDER BY a.id DESC LIMIT 1').get(ref, cid) as unknown as Applied | undefined;
const lessonsOf = (db: Db, ref: number): Map<string, number> => new Map((db.prepare("SELECT p.content_id c, p.entity_id e FROM package_items p JOIN lessons l ON l.id = p.entity_id AND l.status = 'published' WHERE p.package_ref = ? AND p.entity_type = 'lesson'").all(ref) as { c: string; e: number }[]).map((x) => [x.c, x.e]));

export function packagePaths(db: Db, ref: number, c: CheckedPackage): PathView[] {
  const live = lessonsOf(db, ref); const topics = resolveTopics(db, ref, c); const titles = new Map(c.items.map((i) => [i.contentId, i.title]));
  return c.items.filter((i) => i.type === 'learning_path' && i.valid).map((i) => {
    const p = i.data as LearningPathItem; const a = lastApplied(db, ref, i.contentId); const stages = p.stages.map((s) => ({ topic: topics.get(s.curriculum_ref)?.topic ?? null, name: topics.get(s.curriculum_ref)?.name ?? s.curriculum_ref, items: s.items.map((x) => ({ title: titles.get(x.content_id) ?? x.content_id, required: x.required, ready: live.has(x.content_id) })) }));
    return { contentId: i.contentId, title: p.title, description: p.description, stages: stages.map(({ topic, items }) => ({ topic, items })), missing: [...stages.filter((s) => s.topic === null).map((s) => `Defina o assunto "${s.name}".`), ...stages.flatMap((s) => s.items).filter((x) => !x.ready).map((x) => `"${x.title}" ainda não está publicada.`)], applied: a ? { id: a.id, goalId: a.goal_id, goal: a.goal, mode: a.mode, at: a.applied_at, canUndo: getPath(db, a.path_id).version === a.path_version } : null };
  });
}
const slugify = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'trilha';
const free = (base: string, taken: (s: string) => boolean) => { let s = base; for (let n = 2; taken(s); n++) s = `${base}-${n}`; return s; };

/** As etapas do pacote sobre as seções existentes. */
function mergeInto(sections: PlanSection[], stages: PlanStage[], subjectOf: (topic: number) => number): PlanSection[] {
  const out = sections.map((x) => ({ nodeId: x.nodeId, stages: x.stages.map((s) => ({ nodeId: s.nodeId, requires: [...s.requires], items: s.items.map((i) => ({ lessonId: i.lessonId, required: i.required })) })) })); const mine = new Set(stages.flatMap((s) => s.items.map((i) => i.lessonId)));
  for (const s of stages) {
    let cur = out.flatMap((x) => x.stages).find((x) => x.nodeId === s.nodeId); if (!cur) { const subj = subjectOf(s.nodeId); let sec = out.find((x) => x.nodeId === subj); if (!sec) { sec = { nodeId: subj, stages: [] }; out.push(sec); } cur = { nodeId: s.nodeId, requires: [], items: [] }; sec.stages.push(cur); }
    // As aulas do pacote ocupam, na ordem do pacote, os lugares que já tinham; as que faltavam vão para o fim. O resto não sai do lugar.
    const queue = s.items.map((i) => ({ ...i })); const here = new Set(cur.items.filter((i) => mine.has(i.lessonId)).map((i) => i.lessonId)); const slots = cur.items.map((i) => (here.has(i.lessonId) ? null : i)); cur.items = [...slots.flatMap((i) => (i ? [i] : queue.length ? [queue.shift()!] : [])), ...queue]; cur.requires = [...new Set([...cur.requires, ...s.requires])];
  }
  const home = new Map(stages.flatMap((s) => s.items.map((i) => [i.lessonId, s.nodeId] as const))); // uma aula citada noutra etapa muda de etapa, em vez de aparecer duas vezes
  for (const x of out) { for (const s of x.stages) s.items = s.items.filter((i) => !home.has(i.lessonId) || home.get(i.lessonId) === s.nodeId); }
  const gone = new Set(out.flatMap((x) => x.stages).filter((s) => !s.items.length && !sections.some((y) => y.stages.some((z) => z.nodeId === s.nodeId && !z.items.length))).map((s) => s.nodeId)); for (const x of out) { x.stages = x.stages.filter((s) => !gone.has(s.nodeId)); for (const s of x.stages) s.requires = s.requires.filter((r) => !gone.has(r)); }
  return out.filter((x) => x.stages.length || sections.some((y) => y.nodeId === x.nodeId && !y.stages.length));
}
export type PathTarget = { mode: 'merge' | 'replace'; goalId: number } | { mode: 'replace'; newGoal: { name: string; description: string } };
export function applyPath(db: Db, actor: Actor, importId: number, contentId: string, target: PathTarget): { goalId: number; pathId: number; lessons: number } {
  need(actor, 'structure:manage');
  return transaction(db, () => {
    const r = db.prepare('SELECT package_ref r, checked c, status s FROM package_imports WHERE id = ?').get(importId) as { r: number; c: string; s: string } | undefined; if (!r) throw notFound('Pacote não encontrado.'); if (r.s !== 'imported') throw conflict('wrong_state', 'Importe o conteúdo antes de aplicar a trilha.');
    const c = JSON.parse(r.c) as CheckedPackage; const view = packagePaths(db, r.r, c).find((x) => x.contentId === contentId); if (!view) throw notFound('Trilha não encontrada no pacote.'); if (view.missing.length) throw new HttpError(422, 'path_not_ready', view.missing.slice(0, 5).join(' ') + (view.missing.length > 5 ? ` E mais ${view.missing.length - 5}.` : ''));
    const p = c.items.find((i) => i.contentId === contentId)!.data as LearningPathItem; const topics = resolveTopics(db, r.r, c); const live = lessonsOf(db, r.r); const nodeOf = (id: string) => topics.get(p.stages.find((s) => s.stage_id === id)!.curriculum_ref)!.topicId!;
    const byRef = new Map(p.stages.map((s) => [s.curriculum_ref, topics.get(s.curriculum_ref)!.topicId!])); const extra = new Map<number, number[]>(); for (const x of Array.isArray(c.prerequisites) ? c.prerequisites : []) { const to = byRef.get(x.nodeId); if (to) extra.set(to, x.requires.flatMap((q) => (byRef.has(q) ? [byRef.get(q)!] : []))); }
    const nodes = p.stages.map((s) => byRef.get(s.curriculum_ref)!); if (new Set(nodes).size !== nodes.length) throw new HttpError(422, 'invalid_plan', 'Duas etapas do pacote foram ligadas ao mesmo assunto. Escolha assuntos diferentes.');
    const stages: PlanStage[] = p.stages.map((s) => { const n = byRef.get(s.curriculum_ref)!; return { nodeId: n, requires: [...new Set([...s.requires.map(nodeOf), ...(extra.get(n) ?? [])])].filter((q) => q !== n), items: s.items.map((i) => ({ lessonId: live.get(i.content_id)!, required: i.required })) }; });
    const subjectOf = (t: number) => (db.prepare('SELECT subject_id s FROM topics WHERE id = ?').get(t) as { s: number }).s; const at = new Date().toISOString(); let goalId: number;
    if ('newGoal' in target) { const name = target.newGoal.name.trim(); if (name.length < 3) throw new HttpError(400, 'invalid_name', 'Dê um nome ao objetivo.'); if (db.prepare('SELECT 1 FROM goals WHERE name = ? COLLATE NOCASE').get(name)) throw conflict('goal_exists', 'Já existe um objetivo com este nome.'); const slug = free(slugify(name), (s) => !!db.prepare('SELECT 1 FROM goals WHERE slug = ?').get(s)); goalId = Number(db.prepare('INSERT INTO goals (slug, name, description, available, position) VALUES (?, ?, ?, 1, (SELECT COALESCE(MAX(position), 0) + 1 FROM goals))').run(slug, name.slice(0, 120), target.newGoal.description.trim().slice(0, 500) || p.description).lastInsertRowid); recordAudit(db, { actor, action: 'goal.create', targetType: 'goal', targetId: goalId }); }
    else { goalId = target.goalId; if (!db.prepare('SELECT 1 FROM goals WHERE id = ?').get(goalId)) throw notFound('Objetivo não encontrado.'); }
    const current = publishedPathId(db, goalId); let pathId: number; let previousPlan: string | null = null; let previousPath: number | null = null; let mode = target.mode; if (mode === 'merge' && current === null) mode = 'replace';
    if (mode === 'merge') { pathId = current!; const plan = getPlan(db, pathId); previousPlan = JSON.stringify(plan.sections); store(db, actor, pathId, check(db, mergeInto(plan.sections, stages, subjectOf))); }
    else {
      const slug = free(slugify(p.title), (s) => !!db.prepare('SELECT 1 FROM learning_paths WHERE goal_id = ? AND slug = ?').get(goalId, s)); pathId = Number(db.prepare('INSERT INTO learning_paths (goal_id, slug, name, description) VALUES (?, ?, ?, ?)').run(goalId, slug, p.title, p.description).lastInsertRowid); recordAudit(db, { actor, action: 'path.create', targetType: 'learning_path', targetId: pathId });
      store(db, actor, pathId, check(db, mergeInto([], stages, subjectOf))); previousPath = current; if ('newGoal' in target) previousPlan = '"new_goal"'; if (current !== null) setStatus(db, actor, current, 'archived'); setStatus(db, actor, pathId, 'published');
    }
    db.prepare('INSERT INTO package_paths (package_ref, content_id, import_id, goal_id, path_id, mode, path_version, previous_path_id, previous_plan, applied_by, applied_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(r.r, contentId, importId, goalId, pathId, mode, getPath(db, pathId).version, previousPath, previousPlan, actor.id, at);
    recordAudit(db, { actor, action: 'package.path_apply', targetType: 'package', targetId: importId, detail: { contentId, goalId, pathId, mode } }); return { goalId, pathId, lessons: stages.reduce((n, s) => n + s.items.length, 0) };
  });
}
const check = (db: Db, sections: PlanSection[]): PlanSection[] => { const bad = validatePlan(db, sections); if (bad.length) throw new HttpError(422, 'invalid_plan', `A trilha não pode ser aplicada: ${bad.join(' ')}`); return sections; };
const store = (db: Db, actor: Actor, id: number, sections: PlanSection[]) => savePlanIn(db, actor, id, getPath(db, id).version, sections);
function setStatus(db: Db, actor: Actor, id: number, status: 'published' | 'archived'): void { db.prepare('UPDATE learning_paths SET status = ?, version = version + 1, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), id); recordAudit(db, { actor, action: status === 'published' ? 'path.publish' : 'path.archive', targetType: 'learning_path', targetId: id }); }

export function undoPath(db: Db, actor: Actor, importId: number, appliedId: number): void {
  need(actor, 'structure:manage');
  transaction(db, () => {
    const a = db.prepare('SELECT a.*, g.name goal FROM package_paths a JOIN goals g ON g.id = a.goal_id JOIN package_imports i ON i.package_ref = a.package_ref WHERE a.id = ? AND i.id = ? AND a.undone_at IS NULL').get(appliedId, importId) as unknown as Applied | undefined; if (!a) throw notFound('Nada para desfazer.');
    if (getPath(db, a.path_id).version !== a.path_version) throw conflict('path_changed', 'A trilha mudou depois de aplicada. Desfazer apagaria essa mudança.');
    if (a.mode === 'merge') store(db, actor, a.path_id, check(db, JSON.parse(a.previous_plan!) as PlanSection[])); else { setStatus(db, actor, a.path_id, 'archived'); if (a.previous_path_id !== null) setStatus(db, actor, a.previous_path_id, 'published'); else if (a.previous_plan === '"new_goal"') db.prepare('UPDATE goals SET available = 0 WHERE id = ?').run(a.goal_id); }
    db.prepare('UPDATE package_paths SET undone_at = ? WHERE id = ?').run(new Date().toISOString(), appliedId); recordAudit(db, { actor, action: 'package.path_undo', targetType: 'package', targetId: importId, detail: { pathId: a.path_id } });
  });
}
