import { transaction, type Db } from '../../db/connection';
import { createNodeIn, editedByStaff, moveNodeIn, patchNodeIn } from '../curriculum/nodes';
import { ensurePathIn, ensureSectionIn, ensureStageIn, pathEditedByStaff } from '../curriculum/paths';
import type { Curriculum } from './curriculum';

/** Problemas do plano (vazio = válido). Roda antes de gravar e nos testes. */
export function validateCurriculum(c: Curriculum): string[] {
  const out: string[] = []; const areas = new Set(c.areas.map((a) => a.slug)); const subjects = new Set<string>();
  for (const s of c.subjects) {
    if (!areas.has(s.area)) out.push(`${s.slug}: área '${s.area}' não existe`);
    if (subjects.has(s.slug)) out.push(`${s.slug}: matéria repetida`); subjects.add(s.slug);
    const units = new Set<string>(); const topics = new Set<string>();
    for (const u of s.units) {
      if (units.has(u.slug)) out.push(`${s.slug} > ${u.slug}: unidade repetida`); units.add(u.slug);
      if (!u.ref.trim()) out.push(`${s.slug} > ${u.slug}: sem referência à matriz`);
      if (u.topics.length === 0) out.push(`${s.slug} > ${u.slug}: sem tópicos`);
      for (const t of u.topics) {
        if (topics.has(t.slug)) out.push(`${s.slug} > ${t.slug}: tópico repetido na matéria`); topics.add(t.slug);
        if (!t.slug || !t.name.trim() || !t.description.trim()) out.push(`${s.slug} > ${t.name}: nome ou descrição vazios`);
      }
    }
  }
  return out;
}

/**
 * Grava o plano (idempotente): cria os elementos que faltam na árvore curricular, põe cada um no lugar e completa a trilha do objetivo.
 * Roda DEPOIS do seed de conteúdo. Não toca em lições nem questões, nunca apaga, e deixa em paz tudo o que alguém da equipe já editou
 * (elemento por elemento, e a ordem da trilha).
 * Pré-requisito: cada estrela nova depende da anterior da MESMA unidade; a 1ª de cada unidade é livre, para o aluno escolher por onde ir.
 */
export function organizeContent(db: Db, c: Curriculum): { areas: number; subjects: number; units: number; topics: number } {
  const problems = validateCurriculum(c); if (problems.length) throw new Error(`Plano de conteúdo inválido:\n- ${problems.join('\n- ')}`);
  const goal = db.prepare('SELECT id, name FROM goals WHERE slug = ?').get(c.goal) as { id: number; name: string } | undefined; if (!goal) throw new Error(`Objetivo '${c.goal}' não existe.`);
  const n = { areas: 0, subjects: 0, units: 0, topics: 0 };
  const idOf = (r: unknown): number | null => (r as { id: number } | undefined)?.id ?? null;
  /** Cria, ou atualiza e move para o lugar do plano, se ninguém da equipe mexeu. */
  const put = (found: number | null, parentId: number | null, nodeType: string, slug: string, position: number, text: { name: string; description?: string; reference?: string }): number => {
    if (found === null) return createNodeIn(db, null, { parentId, nodeType, slug, position, ...text });
    if (!editedByStaff(db, found)) { moveNodeIn(db, null, found, parentId, position); patchNodeIn(db, null, found, { ...text, position }); }
    return found;
  };
  transaction(db, () => {
    const pathId = ensurePathIn(db, goal.id, goal.name); const order = !pathEditedByStaff(db, pathId);
    const areaIds = new Map(c.areas.map((a, i) => { n.areas++; return [a.slug, put(idOf(db.prepare("SELECT n.id FROM curriculum_nodes n JOIN node_types k ON k.slug = n.node_type WHERE k.role = 'area' AND n.slug = ?").get(a.slug)), null, 'area', a.slug, i + 1, { name: a.name })]; }));
    c.subjects.forEach((s, si) => {
      const sid = put(findSubject(db, s.slug), areaIds.get(s.area)!, 'disciplina', s.slug, si + 1, { name: s.name }); n.subjects++;
      const section = ensureSectionIn(db, pathId, sid, order ? si + 1 : undefined); let pos = 0;
      s.units.forEach((u, ui) => {
        const uid = put(idOf(db.prepare("SELECT id FROM curriculum_nodes WHERE subject_id = ? AND node_type = 'unidade' AND slug = ?").get(sid, u.slug)), sid, 'unidade', u.slug, ui + 1, { name: u.name, reference: u.ref }); n.units++;
        let previous: number | null = null;
        for (const t of u.topics) {
          const tid = put(findTopic(db, sid, t.slug), uid, 'topico', t.slug, ++pos, { name: t.name, description: t.description }); n.topics++;
          ensureStageIn(db, pathId, section, tid, { ...(order ? { position: pos } : {}), requires: previous === null ? [] : [previous] }); previous = tid;
        }
      });
    });
  });
  return n;
}

/** Disciplina pelo identificador: é a mesma para qualquer objetivo. */
export const findSubject = (db: Db, slug: string): number | null => (db.prepare('SELECT id FROM subjects WHERE slug = ? ORDER BY id LIMIT 1').get(slug) as { id: number } | undefined)?.id ?? null;
/** Tópico pelo identificador dentro da disciplina, esteja em que nível estiver. */
export const findTopic = (db: Db, subjectId: number, slug: string): number | null => (db.prepare("SELECT id FROM curriculum_nodes WHERE subject_id = ? AND node_type = 'topico' AND slug = ? ORDER BY id LIMIT 1").get(subjectId, slug) as { id: number } | undefined)?.id ?? null;
