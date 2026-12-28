/** Exportação de questões em CSV (UTF-8 com BOM, `;`), reimportável. Fórmulas neutralizadas. */
import { OPTION_LETTERS } from '../../../shared/question-text';
import type { Db } from '../../db/connection';
import { HttpError, forbidden } from '../../http/errors';
import { toCsv } from '../../lib/csv';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { Actor } from './revisions';
import { assignedSubjects, isScoped } from './scope';

export const EXPORT_HEADER = ['id', 'status', 'version', 'lesson_id', 'prompt', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'correct', 'explanation', 'difficulty', 'source', 'origin', 'bank', 'year', 'references'];
const MAX_EXPORT_ROWS = 20_000;

export function exportQuestionsCsv(
  db: Db, actor: Actor, opts: { lessonId?: number; status?: 'published' | 'archived' },
): { csv: string; rows: number } {
  if (!can(actor.role, 'export:run')) throw forbidden('Você não tem permissão para exportar.');
  const where: string[] = []; const args: (string | number)[] = [];
  if (opts.lessonId !== undefined) { where.push('q.lesson_id = ?'); args.push(opts.lessonId); }
  if (opts.status) { where.push('q.status = ?'); args.push(opts.status); }
  if (isScoped(actor)) {
    const mine = assignedSubjects(db, actor.id);
    if (mine.length === 0) where.push('0');
    else { where.push(`t.subject_id IN (${mine.map(() => '?').join(',')})`); args.push(...mine); }
  }
  const rows = db.prepare(
    `SELECT q.id, q.status, q.version, q.lesson_id, q.prompt, q.explanation, q.difficulty, q.source, q.origin, q.year,
            b.slug AS bank,
            (SELECT group_concat(reference_id, '|') FROM (SELECT reference_id FROM question_references WHERE question_id = q.id ORDER BY reference_id)) AS refs
       FROM questions q
       JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id
       LEFT JOIN question_banks b ON b.id = q.bank_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY q.lesson_id, q.position, q.id LIMIT ${MAX_EXPORT_ROWS + 1}`,
  ).all(...args) as { id: number; status: string; version: number; lesson_id: number; prompt: string; explanation: string; difficulty: string; source: string; origin: string; year: number | null; bank: string | null; refs: string | null }[];
  if (rows.length > MAX_EXPORT_ROWS) throw new HttpError(422, 'too_many_rows', `Mais de ${MAX_EXPORT_ROWS} questões: filtre por lição.`);
  const opt = db.prepare('SELECT label, is_correct FROM question_options WHERE question_id = ? ORDER BY position');
  const out = rows.map((r) => {
    const o = opt.all(r.id) as { label: string; is_correct: number }[];
    const correct = o.findIndex((x) => x.is_correct === 1);
    return [
      String(r.id), r.status, String(r.version), String(r.lesson_id), r.prompt,
      o[0]?.label ?? '', o[1]?.label ?? '', o[2]?.label ?? '', o[3]?.label ?? '', o[4]?.label ?? '',
      correct >= 0 ? OPTION_LETTERS[correct]! : '', r.explanation, r.difficulty, r.source, r.origin, r.bank ?? '', r.year === null ? '' : String(r.year), r.refs ?? '',
    ];
  });
  recordAudit(db, { actor, action: 'export.questions', detail: { rows: out.length } });
  return { csv: toCsv(EXPORT_HEADER, out), rows: out.length };
}
