/**
 * Trilhas: como um objetivo percorre o conhecimento. Guardam só REFERÊNCIAS (elemento curricular, lição) e a organização própria:
 * matérias, estrelas, ordem, pré-requisitos e o que é obrigatório. A mesma lição pode estar em quantas trilhas for preciso.
 * POLÍTICA DE VERSÃO (explícita, a mesma para toda trilha): o aluno recebe sempre a versão PUBLICADA da lição. Uma correção chega a todas
 * as trilhas de uma vez. A trilha guarda a versão de quando a lição entrou (`lessonVersion`), para a equipe ver o que mudou desde então;
 * e cada tentativa guarda a versão usada, então o que o aluno já fez não muda.
 * O progresso do aluno é por lição, nunca por posição na trilha: reorganizar não apaga nada de ninguém.
 */
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { checkName, checkSlug, need, type Actor } from './nodes';

export interface PlanItem { lessonId: number; required: boolean; /** Só leitura: versão de quando entrou na trilha e versão publicada agora. */ lessonVersion?: number; currentVersion?: number }
export interface PlanStage { nodeId: number; /** Elementos de OUTRAS estrelas desta trilha que precisam ser concluídos antes. */ requires: number[]; items: PlanItem[] }
export interface PlanSection { nodeId: number; stages: PlanStage[] }
export interface PathInfo { id: number; goalId: number; slug: string; name: string; description: string; status: 'draft' | 'published' | 'archived'; version: number }
export interface PathPlan extends PathInfo { versionPolicy: 'latest_published'; sections: PlanSection[] }

const info = (r: { id: number; goal_id: number; slug: string; name: string; description: string; status: PathInfo['status']; version: number }): PathInfo => ({ id: r.id, goalId: r.goal_id, slug: r.slug, name: r.name, description: r.description, status: r.status, version: r.version });
export function getPath(db: Db, id: number): PathInfo { const r = db.prepare('SELECT * FROM learning_paths WHERE id = ?').get(id); if (!r) throw notFound('Trilha não encontrada.'); return info(r as never); }
export const listPaths = (db: Db): PathInfo[] => db.prepare('SELECT * FROM learning_paths ORDER BY goal_id, id').all().map((r) => info(r as never));
/** A trilha que os alunos do objetivo seguem. */
export const publishedPathId = (db: Db, goalId: number): number | null => (db.prepare("SELECT id FROM learning_paths WHERE goal_id = ? AND status = 'published'").get(goalId) as { id: number } | undefined)?.id ?? null;

export function getPlan(db: Db, id: number): PathPlan {
  const p = getPath(db, id);
  const items = db.prepare('SELECT i.stage_id s, i.lesson_id l, i.required r, i.lesson_version v, l.version c FROM path_items i JOIN path_stages s ON s.id = i.stage_id JOIN lessons l ON l.id = i.lesson_id WHERE s.path_id = ? ORDER BY i.position, i.id').all(id) as { s: number; l: number; r: number; v: number; c: number }[];
  const reqs = db.prepare('SELECT r.stage_id s, b.node_id n FROM path_stage_requirements r JOIN path_stages a ON a.id = r.stage_id JOIN path_stages b ON b.id = r.requires_stage_id WHERE a.path_id = ? ORDER BY b.position, b.id').all(id) as { s: number; n: number }[];
  const stages = db.prepare('SELECT id, section_id x, node_id n FROM path_stages WHERE path_id = ? ORDER BY position, id').all(id) as { id: number; x: number; n: number }[];
  return { ...p, versionPolicy: 'latest_published', sections: (db.prepare('SELECT id, node_id n FROM path_sections WHERE path_id = ? ORDER BY position, id').all(id) as { id: number; n: number }[]).map((x) => ({
    nodeId: x.n, stages: stages.filter((s) => s.x === x.id).map((s) => ({ nodeId: s.n, requires: reqs.filter((r) => r.s === s.id).map((r) => r.n), items: items.filter((i) => i.s === s.id).map((i) => ({ lessonId: i.l, required: i.r === 1, lessonVersion: i.v, currentVersion: i.c })) })) })) };
}

/** Problemas do plano, em português. Vazio = pode gravar. */
export function validatePlan(db: Db, sections: PlanSection[]): string[] {
  const out: string[] = []; const all = sections.flatMap((s) => s.stages); const nodes = new Set<number>(); const seen = new Set<number>();
  const node = db.prepare('SELECT n.name, k.role FROM curriculum_nodes n JOIN node_types k ON k.slug = n.node_type WHERE n.id = ?'); const lesson = db.prepare('SELECT 1 FROM lessons WHERE id = ?');
  for (const s of sections) {
    const n = node.get(s.nodeId) as { name: string; role: string | null } | undefined;
    if (!n) out.push(`Elemento ${s.nodeId} não existe.`); else if (n.role !== 'subject') out.push(`“${n.name}” não é uma disciplina.`);
    if (seen.has(s.nodeId)) out.push(`“${n?.name ?? s.nodeId}” aparece duas vezes na trilha.`); seen.add(s.nodeId);
  }
  for (const s of all) {
    const n = node.get(s.nodeId) as { name: string } | undefined; const name = n?.name ?? String(s.nodeId);
    if (!n) out.push(`Elemento ${s.nodeId} não existe.`); if (nodes.has(s.nodeId)) out.push(`“${name}” aparece duas vezes na trilha.`); nodes.add(s.nodeId);
    const ids = s.items.map((i) => i.lessonId); if (new Set(ids).size !== ids.length) out.push(`“${name}” tem lição repetida.`); for (const i of ids) if (!lesson.get(i)) out.push(`Lição ${i} não existe.`);
    if (s.items.length > 0 && !s.items.some((i) => i.required)) out.push(`“${name}” precisa de ao menos uma lição obrigatória.`);
  }
  for (const s of all) for (const r of s.requires) if (r === s.nodeId || !all.some((x) => x.nodeId === r)) out.push(`Pré-requisito ${r} não é outra estrela desta trilha.`);
  const reqs = new Map(all.map((s) => [s.nodeId, s.requires])); const state = new Map<number, 1 | 2>();
  const loops = (id: number): boolean => { if (state.get(id) === 2) return false; if (state.get(id) === 1) return true; state.set(id, 1); const bad = (reqs.get(id) ?? []).some(loops); state.set(id, 2); return bad; };
  if ([...reqs.keys()].some(loops)) out.push('Os pré-requisitos formam um círculo.');
  return out;
}
const snapshot = (db: Db, id: number, actor: Actor | null): void => { const { sections, version } = getPlan(db, id); db.prepare('INSERT INTO learning_path_versions (path_id, version, plan, actor_id, at) VALUES (?, ?, ?, ?, ?)').run(id, version, JSON.stringify(sections), actor?.id ?? null, new Date().toISOString()); };

export function createPath(db: Db, actor: Actor, input: { goalId: number; slug: string; name: string; description?: string | undefined }): PathInfo {
  need(actor, 'structure:manage'); const slug = checkSlug(input.slug); const name = checkName(input.name, 'Trilha');
  if (!db.prepare('SELECT 1 FROM goals WHERE id = ?').get(input.goalId)) throw notFound('Objetivo não encontrado.');
  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM learning_paths WHERE goal_id = ? AND slug = ?').get(input.goalId, slug)) throw conflict('slug_taken', 'Já existe uma trilha com este identificador neste objetivo.');
    const id = Number(db.prepare('INSERT INTO learning_paths (goal_id, slug, name, description) VALUES (?, ?, ?, ?)').run(input.goalId, slug, name, (input.description ?? '').trim().slice(0, 500)).lastInsertRowid); snapshot(db, id, actor);
    recordAudit(db, { actor, action: 'path.create', targetType: 'learning_path', targetId: id }); return getPath(db, id);
  });
}
/** Troca o plano inteiro de uma vez (tudo ou nada). Exige a versão que a pessoa estava vendo. */
export function savePlan(db: Db, actor: Actor, id: number, version: number, sections: PlanSection[]): PathPlan {
  need(actor, 'structure:manage');
  return transaction(db, () => savePlanIn(db, actor, id, version, sections));
}
/** O mesmo, para quem já está numa transação. */
export function savePlanIn(db: Db, actor: Actor, id: number, version: number, sections: PlanSection[]): PathPlan {
    need(actor, 'structure:manage'); const p = getPath(db, id); if (p.version !== version) throw conflict('stale_version', 'Esta trilha foi alterada por outra pessoa. Recarregue e tente de novo.');
    const problems = validatePlan(db, sections); if (problems.length) throw new HttpError(422, 'invalid_plan', 'O plano da trilha tem problemas.', problems.map((message) => ({ field: 'sections', message })));
    // Quem continua na trilha mantém a data e a versão de quando entrou.
    const since = new Map((db.prepare('SELECT i.lesson_id l, MIN(i.lesson_version) v, MIN(i.created_at) c FROM path_items i JOIN path_stages s ON s.id = i.stage_id WHERE s.path_id = ? GROUP BY i.lesson_id').all(id) as { l: number; v: number; c: string | null }[]).map((r) => [r.l, r])); const at = new Date().toISOString();
    db.prepare('DELETE FROM path_sections WHERE path_id = ?').run(id); // estrelas, itens e pré-requisitos caem junto
    const stageIds = new Map<number, number>(); const lv = db.prepare('SELECT version v FROM lessons WHERE id = ?');
    sections.forEach((s, si) => {
      const x = Number(db.prepare('INSERT INTO path_sections (path_id, node_id, position) VALUES (?, ?, ?)').run(id, s.nodeId, si + 1).lastInsertRowid);
      s.stages.forEach((g, gi) => { const st = Number(db.prepare('INSERT INTO path_stages (path_id, section_id, node_id, position) VALUES (?, ?, ?, ?)').run(id, x, g.nodeId, gi + 1).lastInsertRowid); stageIds.set(g.nodeId, st);
        g.items.forEach((i, ii) => { const old = since.get(i.lessonId); db.prepare('INSERT INTO path_items (stage_id, lesson_id, position, required, lesson_version, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(st, i.lessonId, ii + 1, i.required ? 1 : 0, old ? old.v : (lv.get(i.lessonId) as { v: number }).v, old ? old.c : at); }); });
    });
    for (const g of sections.flatMap((s) => s.stages)) for (const r of new Set(g.requires)) db.prepare('INSERT INTO path_stage_requirements (stage_id, requires_stage_id) VALUES (?, ?)').run(stageIds.get(g.nodeId)!, stageIds.get(r)!);
    db.prepare('UPDATE learning_paths SET version = version + 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id); snapshot(db, id, actor);
    recordAudit(db, { actor, action: 'path.update', targetType: 'learning_path', targetId: id }); return getPlan(db, id);
}
/** Publicar uma trilha arquiva a anterior do mesmo objetivo: o aluno segue uma por vez. */
export function setPathStatus(db: Db, actor: Actor, id: number, version: number, status: PathInfo['status']): PathInfo {
  need(actor, 'structure:manage');
  return transaction(db, () => {
    const p = getPath(db, id); if (p.version !== version) throw conflict('stale_version', 'Esta trilha foi alterada por outra pessoa. Recarregue e tente de novo.'); if (p.status === status) return p;
    if (status === 'published') { if (!db.prepare('SELECT 1 FROM path_items i JOIN path_stages s ON s.id = i.stage_id WHERE s.path_id = ? LIMIT 1').get(id)) throw conflict('empty_path', 'A trilha ainda não tem nenhuma lição.'); db.prepare("UPDATE learning_paths SET status = 'archived', version = version + 1 WHERE goal_id = ? AND status = 'published'").run(p.goalId); }
    db.prepare('UPDATE learning_paths SET status = ?, version = version + 1, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), id);
    recordAudit(db, { actor, action: `path.${status === 'published' ? 'publish' : status === 'archived' ? 'archive' : 'unpublish'}`, targetType: 'learning_path', targetId: id }); return getPath(db, id);
  });
}
/** Alguém da equipe já organizou esta trilha? O plano de conteúdos do código só acrescenta o que falta, sem reordenar. */
export const pathEditedByStaff = (db: Db, id: number): boolean => db.prepare('SELECT 1 FROM learning_path_versions WHERE path_id = ? AND actor_id IS NOT NULL LIMIT 1').get(id) !== undefined;

// ---- Peças usadas pela carga de conteúdo e pela publicação (dentro da transação de quem chama) ----------------------------

export function ensurePathIn(db: Db, goalId: number, goalName: string): number {
  const cur = publishedPathId(db, goalId); if (cur !== null) return cur;
  return Number(db.prepare("INSERT INTO learning_paths (goal_id, slug, name, status) VALUES (?, 'principal', ?, 'published')").run(goalId, `Trilha ${goalName}`).lastInsertRowid);
}
export function ensureSectionIn(db: Db, pathId: number, nodeId: number, position?: number): number {
  const r = db.prepare('SELECT id, position p FROM path_sections WHERE path_id = ? AND node_id = ?').get(pathId, nodeId) as { id: number; p: number } | undefined;
  if (r) { if (position !== undefined && position !== r.p) db.prepare('UPDATE path_sections SET position = ? WHERE id = ?').run(position, r.id); return r.id; }
  const pos = position ?? (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM path_sections WHERE path_id = ?').get(pathId) as { p: number }).p;
  return Number(db.prepare('INSERT INTO path_sections (path_id, node_id, position) VALUES (?, ?, ?)').run(pathId, nodeId, pos).lastInsertRowid);
}
/** Põe um elemento como estrela da trilha. Se já estiver, só ajusta a ordem; os pré-requisitos existentes são mantidos. */
export function ensureStageIn(db: Db, pathId: number, sectionId: number, nodeId: number, opts: { position?: number; requires?: readonly number[] } = {}): { id: number; created: boolean } {
  const r = db.prepare('SELECT id, position p FROM path_stages WHERE path_id = ? AND node_id = ?').get(pathId, nodeId) as { id: number; p: number } | undefined;
  if (r) { if (opts.position !== undefined && opts.position !== r.p) db.prepare('UPDATE path_stages SET position = ? WHERE id = ?').run(opts.position, r.id); return { id: r.id, created: false }; }
  const pos = opts.position ?? (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM path_stages WHERE section_id = ?').get(sectionId) as { p: number }).p;
  const id = Number(db.prepare('INSERT INTO path_stages (path_id, section_id, node_id, position) VALUES (?, ?, ?, ?)').run(pathId, sectionId, nodeId, pos).lastInsertRowid);
  for (const n of opts.requires ?? []) db.prepare('INSERT INTO path_stage_requirements (stage_id, requires_stage_id) SELECT ?, id FROM path_stages WHERE path_id = ? AND node_id = ?').run(id, pathId, n);
  for (const l of db.prepare('SELECT id FROM lessons WHERE topic_id = ? ORDER BY position, id').all(nodeId) as { id: number }[]) ensureItemIn(db, id, l.id);
  return { id, created: true };
}
function ensureItemIn(db: Db, stageId: number, lessonId: number): boolean {
  return Number(db.prepare(`INSERT OR IGNORE INTO path_items (stage_id, lesson_id, position, lesson_version, created_at) SELECT ?, l.id, (SELECT COALESCE(MAX(position), 0) + 1 FROM path_items WHERE stage_id = ?), l.version, ? FROM lessons l WHERE l.id = ?`).run(stageId, stageId, new Date().toISOString(), lessonId).changes) > 0;
}
/**
 * Lição nova: entra no fim da estrela do seu tópico, em toda trilha que já tenha esse tópico.
 * A trilha ganha versão nova: quem estava com ela aberta para organizar é avisado, em vez de apagar a lição sem ver.
 */
export function placeLessonIn(db: Db, lessonId: number, actor: Actor | null): void {
  for (const s of db.prepare('SELECT s.id, s.path_id p FROM path_stages s JOIN lessons l ON l.topic_id = s.node_id WHERE l.id = ?').all(lessonId) as { id: number; p: number }[]) {
    if (!ensureItemIn(db, s.id, lessonId) || !actor) continue; // a carga inicial não gera versões
    db.prepare('UPDATE learning_paths SET version = version + 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), s.p); snapshot(db, s.p, null);
  }
}
