import type { Db } from '../../db/connection';
import { publishedPathId } from '../curriculum/paths';
import type { LessonSummary, SubjectSummary, TopicSummary, TrailResponse } from '../../../shared/api';

interface SectionRow { id: number; node_id: number; slug: string; name: string }
interface StageRow { id: number; section_id: number; node_id: number; parent_id: number | null; slug: string; name: string; description: string; position: number }
interface ItemRow { stage_id: number; id: number; slug: string; title: string; summary: string; position: number; xp_reward: number; required: number; role: string; media: number; question_count: number }
interface Placed { id: number; parent_id: number | null; slug: string; name: string; role: string | null }

/** Os elementos da árvore por id, para subir dela sem uma consulta por nível. */
const loadPlaces = (db: Db): Map<number, Placed> => new Map((db.prepare('SELECT n.id, n.parent_id, n.slug, n.name, k.role FROM curriculum_nodes n JOIN node_types k ON k.slug = n.node_type').all() as unknown as Placed[]).map((r) => [r.id, r]));
/** A área mais próxima acima do elemento, em qualquer altura. */
function areaOf(places: Map<number, Placed>, id: number): Placed | null {
  for (let p = places.get(id)?.parent_id ?? null; p !== null; p = places.get(p)?.parent_id ?? null) if (places.get(p)!.role === 'area') return places.get(p)!;
  return null;
}
/** Grupo do tópico: o elemento logo acima dele. A chave é o caminho desde a matéria: ramos diferentes podem ter grupos de mesmo nome. */
function groupOf(places: Map<number, Placed>, parentId: number | null, sectionNode: number): { slug: string; name: string } | null {
  if (parentId === null || parentId === sectionNode) return null;
  const slugs: string[] = []; for (let p: number | null = parentId; p !== null && p !== sectionNode; p = places.get(p)!.parent_id) slugs.unshift(places.get(p)!.slug);
  return { slug: slugs.join('/'), name: places.get(parentId)!.name };
}

/**
 * O que a trilha publicada do objetivo mostra ao aluno: matérias > tópicos > lições, em ordem.
 * Vem da TRILHA (ordem, pré-requisitos, obrigatoriedade); nomes e agrupamento vêm da árvore curricular.
 * Consultas em bloco (e não uma por nível) para evitar o problema N+1 conforme o conteúdo cresce.
 */
export function getCatalog(db: Db, goalId: number): SubjectSummary[] {
  const pathId = publishedPathId(db, goalId); if (pathId === null) return [];
  const places = loadPlaces(db);
  const sections = db.prepare("SELECT x.id, x.node_id, n.slug, n.name FROM path_sections x JOIN curriculum_nodes n ON n.id = x.node_id WHERE x.path_id = ? AND n.status = 'published' ORDER BY x.position, x.id").all(pathId) as unknown as SectionRow[];
  const stages = db.prepare("SELECT s.id, s.section_id, s.node_id, n.parent_id, n.slug, n.name, n.description, s.position FROM path_stages s JOIN curriculum_nodes n ON n.id = s.node_id WHERE s.path_id = ? AND n.status = 'published' ORDER BY s.position, s.id").all(pathId) as unknown as StageRow[];
  const items = db.prepare(
    `SELECT * FROM (
       SELECT i.stage_id, l.id, l.slug, l.title, l.summary, i.position, l.xp_reward, l.role, EXISTS (SELECT 1 FROM lesson_blocks b WHERE b.lesson_id = l.id AND b.data IS NOT NULL) AS media, i.required, i.id AS item_id,
              (SELECT COUNT(*) FROM lesson_questions x JOIN questions q ON q.id = x.question_id WHERE x.lesson_id = l.id AND q.status = 'published') AS question_count
         FROM path_items i JOIN path_stages s ON s.id = i.stage_id JOIN lessons l ON l.id = i.lesson_id
        WHERE s.path_id = ? AND l.status = 'published')
      -- lição sem nenhuma questão publicada não é jogável: fica fora da trilha
      WHERE question_count > 0 ORDER BY position, item_id`,
  ).all(pathId) as unknown as ItemRow[];
  const requirements = db.prepare('SELECT r.stage_id s, r.requires_stage_id q FROM path_stage_requirements r JOIN path_stages s ON s.id = r.stage_id WHERE s.path_id = ?').all(pathId) as { s: number; q: number }[];

  const lessonsByStage = new Map<number, LessonSummary[]>();
  for (const l of items) {
    const list = lessonsByStage.get(l.stage_id) ?? [];
    list.push({ id: l.id, slug: l.slug, title: l.title, summary: l.summary, position: l.position, questionCount: l.question_count, xpReward: l.xp_reward, required: l.required === 1, ...(l.role === 'activity' ? { activity: true } : {}), ...(l.media ? { media: true } : {}) });
    lessonsByStage.set(l.stage_id, list);
  }
  // Se as obrigatórias saíram do ar, as que sobraram passam a valer: estrela sem nada a cumprir nunca acenderia.
  for (const list of lessonsByStage.values()) if (!list.some((l) => l.required)) for (const l of list) l.required = true;

  // Tópico sem lição jogável (novo no CMS, ou esvaziado por arquivamento) não aparece para o aluno.
  // Quem dependia dele passa a depender dos pré-requisitos dele (em cadeia), para não travar a trilha.
  const byId = new Map(stages.map((s) => [s.id, s])); const needs = new Map<number, number[]>();
  for (const r of requirements) needs.set(r.s, [...(needs.get(r.s) ?? []), r.q]);
  const effective = (id: number): StageRow[] => {
    const out = new Map<number, StageRow>(); const seen = new Set<number>([id]); const queue = [...(needs.get(id) ?? [])];
    while (queue.length) { const q = queue.shift()!; if (seen.has(q)) continue; seen.add(q); const s = byId.get(q); if (s && lessonsByStage.has(q)) out.set(q, s); else queue.push(...(needs.get(q) ?? [])); }
    return [...out.values()];
  };

  return sections.map((x, i) => ({
    id: x.node_id, slug: x.slug, name: x.name, position: i + 1,
    area: ((a) => (a ? { slug: a.slug, name: a.name } : null))(areaOf(places, x.node_id)),
    topics: stages.filter((s) => s.section_id === x.id && lessonsByStage.has(s.id)).map((s): TopicSummary => ({
      id: s.node_id, slug: s.slug, name: s.name, description: s.description, position: s.position,
      prerequisites: effective(s.id).map((p) => ({ id: p.node_id, slug: p.slug, name: p.name })),
      unit: groupOf(places, s.parent_id, x.node_id), lessons: lessonsByStage.get(s.id)!,
    })),
  })).filter((s) => s.topics.length > 0);
}

/** Mapa de matérias da trilha, por área, dizendo quais já têm lição. */
export function getSubjectMap(db: Db, goalId: number, ready: ReadonlySet<string>): TrailResponse['map'] {
  const pathId = publishedPathId(db, goalId); if (pathId === null) return [];
  const places = loadPlaces(db); const order = new Map((db.prepare('SELECT id, position p FROM curriculum_nodes').all() as { id: number; p: number }[]).map((r) => [r.id, r.p]));
  const groups = new Map<number, { area: Placed; subjects: { slug: string; name: string; ready: boolean }[] }>();
  for (const r of db.prepare("SELECT n.id, n.slug, n.name FROM path_sections x JOIN curriculum_nodes n ON n.id = x.node_id WHERE x.path_id = ? AND n.status = 'published' ORDER BY x.position, x.id").all(pathId) as { id: number; slug: string; name: string }[]) {
    const area = areaOf(places, r.id); if (!area) continue;
    const g = groups.get(area.id) ?? { area, subjects: [] }; g.subjects.push({ slug: r.slug, name: r.name, ready: ready.has(r.slug) }); groups.set(area.id, g);
  }
  return [...groups.values()].sort((a, b) => order.get(a.area.id)! - order.get(b.area.id)!).map((g) => ({ area: { slug: g.area.slug, name: g.area.name }, subjects: g.subjects }));
}
