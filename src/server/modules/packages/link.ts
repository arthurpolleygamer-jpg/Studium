/** O único ponto em que o fluxo editorial conhece pacotes. Só fala com o banco, para não criar dependência em círculo. */
import type { Db } from '../../db/connection';

/** A questão espera uma aula do mesmo pacote que ainda não foi publicada? */
export function packageLessonPending(db: Db, revisionId: number): boolean {
  return !!db.prepare("SELECT 1 FROM package_items q JOIN package_items l ON l.package_ref = q.package_ref AND l.content_id = q.lesson_content_id AND l.entity_type = 'lesson' JOIN cms_revisions r ON r.id = l.revision_id WHERE q.revision_id = ? AND l.entity_id IS NULL AND r.status IN ('draft', 'in_review', 'approved')").get(revisionId);
}
/** Conteúdo de pacote publicado: guarda a que conteúdo ele corresponde e, se for aula, entrega o endereço às questões que a esperavam. */
export function linkPackageContent(db: Db, revisionId: number, type: 'lesson' | 'question', entityId: number): void {
  const p = db.prepare('SELECT package_ref r, content_id c FROM package_items WHERE revision_id = ? AND entity_type = ?').get(revisionId, type) as { r: number; c: string } | undefined; if (!p) return;
  db.prepare('UPDATE package_items SET entity_id = ? WHERE package_ref = ? AND content_id = ?').run(entityId, p.r, p.c); if (type !== 'lesson') return;
  db.prepare("UPDATE cms_revisions SET data = json_set(data, '$.lessonId', ?) WHERE status IN ('draft', 'in_review', 'approved') AND json_extract(data, '$.lessonId') IS NULL AND id IN (SELECT revision_id FROM package_items WHERE package_ref = ? AND lesson_content_id = ? AND entity_type = 'question')").run(entityId, p.r, p.c);
}
