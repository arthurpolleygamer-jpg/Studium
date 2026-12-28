/** O único ponto em que o fluxo editorial conhece pacotes. Só fala com o banco, para não criar dependência em círculo. */
import type { Db } from '../../db/connection';
import type { EntityType } from '../cms/data';

const OPEN = "('draft', 'in_review', 'approved')";
/** A questão espera uma aula do mesmo pacote que ainda não foi publicada? */
export function packageLessonPending(db: Db, revisionId: number): boolean {
  return !!db.prepare(`SELECT 1 FROM package_items q JOIN package_items l ON l.package_ref = q.package_ref AND l.content_id = q.lesson_content_id AND l.entity_type = 'lesson' JOIN cms_revisions r ON r.id = l.revision_id WHERE q.revision_id = ? AND l.entity_id IS NULL AND r.status IN ${OPEN}`).get(revisionId);
}
export interface PackageQuestions { missing: string[]; patch: { questionIds?: number[]; sharedQuestionIds?: number[] } }
/**
 * Atividade ou avaliação que espera questões do mesmo pacote: quais já estão no ar e quais faltam. Nulo = não espera nada
 * (não veio de pacote, ou alguém já escolheu as questões no editor, e a escolha da pessoa vale).
 */
export function packageQuestions(db: Db, revisionId: number): PackageQuestions | null {
  const p = db.prepare('SELECT p.package_ref r, p.content_id c, p.entity_type t, p.question_refs q, v.data d FROM package_items p JOIN cms_revisions v ON v.id = p.revision_id WHERE p.revision_id = ? AND p.question_refs IS NOT NULL').get(revisionId) as { r: number; c: string; t: EntityType; q: string; d: string } | undefined; if (!p) return null;
  const key = p.t === 'exam' ? 'questionIds' : 'sharedQuestionIds'; if (((JSON.parse(p.d) as Record<string, unknown[] | undefined>)[key] ?? []).length) return null; const missing: string[] = []; const ids: number[] = [];
  const q = db.prepare("SELECT x.entity_id id, x.lesson_content_id home FROM package_items x JOIN questions q ON q.id = x.entity_id AND q.status = 'published' WHERE x.package_ref = ? AND x.content_id = ? AND x.entity_type = 'question'"); const home = db.prepare("SELECT lesson_content_id h FROM package_items WHERE package_ref = ? AND content_id = ? AND entity_type = 'question'");
  for (const c of JSON.parse(p.q) as string[]) { if (p.t === 'lesson' && (home.get(p.r, c) as { h: string | null } | undefined)?.h === p.c) continue; // questão própria da atividade: entra depois, por ela mesma
    const x = q.get(p.r, c) as { id: number } | undefined; if (x) ids.push(x.id); else missing.push(c); }
  return { missing, patch: ids.length ? { [key]: ids } : {} };
}
/** Conteúdo de pacote publicado: guarda a que conteúdo ele corresponde e, se for aula, entrega o endereço às questões que a esperavam. */
export function linkPackageContent(db: Db, revisionId: number, type: EntityType, entityId: number, patch: object = {}): void {
  const p = db.prepare('SELECT package_ref r, content_id c FROM package_items WHERE revision_id = ? AND entity_type = ?').get(revisionId, type) as { r: number; c: string } | undefined; if (!p) return;
  // As questões resolvidas agora passam a fazer parte do que "o pacote pôs aqui": sem isto, pareceria edição de alguém.
  db.prepare('UPDATE package_items SET entity_id = ?, data = json_patch(data, ?) WHERE package_ref = ? AND content_id = ?').run(entityId, JSON.stringify(patch), p.r, p.c); if (type !== 'lesson') return;
  db.prepare(`UPDATE cms_revisions SET data = json_set(data, '$.lessonId', ?) WHERE status IN ${OPEN} AND json_extract(data, '$.lessonId') IS NULL AND id IN (SELECT revision_id FROM package_items WHERE package_ref = ? AND lesson_content_id = ? AND entity_type = 'question')`).run(entityId, p.r, p.c);
}
/** Atividade nova entra na trilha logo depois da aula que ela pratica, e não no fim da estrela. */
export function placeAfterLesson(db: Db, revisionId: number, lessonId: number): void {
  const a = db.prepare("SELECT l.entity_id e FROM package_items p JOIN package_items l ON l.package_ref = p.package_ref AND l.content_id = p.after_content_id AND l.entity_type = 'lesson' WHERE p.revision_id = ?").get(revisionId) as { e: number | null } | undefined; if (!a?.e) return;
  for (const s of db.prepare('SELECT a.stage_id s, a.position p, b.id FROM path_items a JOIN path_items b ON b.stage_id = a.stage_id AND b.lesson_id = ? WHERE a.lesson_id = ?').all(lessonId, a.e) as { s: number; p: number; id: number }[]) {
    let after = s.p; for (const x of db.prepare('SELECT i.position p, i.id, l.role FROM path_items i JOIN lessons l ON l.id = i.lesson_id WHERE i.stage_id = ? AND i.position > ? ORDER BY i.position, i.id').all(s.s, s.p) as { p: number; id: number; role: string }[]) { if (x.role !== 'activity' || x.id === s.id) break; after = x.p; } // várias atividades da mesma aula: na ordem em que entram
    db.prepare('UPDATE path_items SET position = position + 1 WHERE stage_id = ? AND position > ?').run(s.s, after); db.prepare('UPDATE path_items SET position = ? WHERE id = ?').run(after + 1, s.id);
  }
}
