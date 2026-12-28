/**
 * Painel e relatórios EDITORIAIS (12.5). Só agregados de conteúdo e de uso das questões.
 * Nunca expõe dados individuais de estudantes: taxas de acerto só aparecem com coorte mínima
 * (MIN_COHORT estudantes distintos); abaixo disso o campo é `null` ("sem dados"), não zero.
 * O professor enxerga apenas as disciplinas atribuídas a ele.
 */
import type { Db } from '../../db/connection';
import { forbidden } from '../../http/errors';
import { can } from '../admin/permissions';
import { assignedSubjects, isScoped } from './scope';
import type { Actor } from './revisions';

export const MIN_COHORT = 10;
/** Menos questões publicadas que isto numa lição = cobertura baixa (a lição já nasce com 4 opções por questão). */
export const MIN_QUESTIONS_PER_LESSON = 3;

function requireReports(actor: Actor): void {
  if (!can(actor.role, 'reports:read')) throw forbidden('Você não tem permissão para ver relatórios.');
}
/** null = sem restrição; lista = disciplinas permitidas (pode ser vazia). */
function allowedSubjects(db: Db, actor: Actor): number[] | null {
  return isScoped(actor) ? assignedSubjects(db, actor.id) : null;
}
const inList = (ids: number[]) => ids.map(() => '?').join(',');

export interface Dashboard {
  scope: 'all' | 'assigned_subjects';
  /** Rascunhos/revisões abertas por situação. */
  open: { draft: number; in_review: number; approved: number };
  /** Fila de revisão: quantas esperam e há quantos dias a mais antiga espera (null = fila vazia). */
  reviewQueue: { waiting: number; oldestWaitingDays: number | null };
  mine: { drafts: number; returned: number };
  reportedQuestions: number;
  live: { lessons: number; questions: number; exams: number; archivedLessons: number; archivedQuestions: number;
          questionsByDifficulty: { facil: number; medio: number; dificil: number } };
  publishedLast7Days: number;
}

export function getDashboard(db: Db, actor: Actor, now: Date = new Date()): Dashboard {
  requireReports(actor);
  const subj = allowedSubjects(db, actor);
  const ph = subj ? inList(subj) : '';
  const revScope = subj
    ? `AND ((entity_type = 'lesson' AND (SELECT subject_id FROM topics WHERE id = json_extract(data, '$.topicId')) IN (${ph}))
          OR (entity_type = 'question' AND (SELECT t.subject_id FROM lessons l JOIN topics t ON t.id = l.topic_id WHERE l.id = json_extract(data, '$.lessonId')) IN (${ph})))`
    : '';
  const revArgs = subj ? [...subj, ...subj] : [];
  const count = (sql: string, args: (string | number)[] = []) => (db.prepare(sql).get(...args) as { n: number }).n;
  const byStatus = (s: string) => count(`SELECT COUNT(*) n FROM cms_revisions WHERE status = ? ${revScope}`, [s, ...revArgs]);

  const oldest = db.prepare(`SELECT MIN(submitted_at) t FROM cms_revisions WHERE status = 'in_review' ${revScope}`).get(...revArgs) as { t: string | null };
  const oldestDays = oldest.t === null ? null : Math.max(0, Math.floor((now.getTime() - Date.parse(oldest.t)) / 86_400_000));

  const lessonScope = subj ? `AND t.subject_id IN (${ph})` : '';
  const lessonCount = (status: string) => count(
    `SELECT COUNT(*) n FROM lessons l JOIN topics t ON t.id = l.topic_id WHERE l.status = ? ${lessonScope}`, [status, ...(subj ?? [])]);
  const questionCount = (status: string, extra = '', more: string[] = []) => count(
    `SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id
      WHERE q.status = ? ${extra} ${lessonScope}`, [status, ...more, ...(subj ?? [])]);

  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  return {
    scope: subj ? 'assigned_subjects' : 'all',
    open: { draft: byStatus('draft'), in_review: byStatus('in_review'), approved: byStatus('approved') },
    reviewQueue: { waiting: byStatus('in_review'), oldestWaitingDays: oldestDays },
    mine: {
      drafts: count(`SELECT COUNT(*) n FROM cms_revisions WHERE status = 'draft' AND author_id = ? ${revScope}`, [actor.id, ...revArgs]),
      returned: count(`SELECT COUNT(*) n FROM cms_revisions WHERE status = 'draft' AND author_id = ? AND review_note IS NOT NULL ${revScope}`, [actor.id, ...revArgs]),
    },
    // Questões (não pessoas) com aviso de aluno em aberto.
    reportedQuestions: count(`SELECT COUNT(DISTINCT r.question_id) n FROM question_reports r JOIN questions q ON q.id = r.question_id JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id WHERE r.resolved_at IS NULL ${lessonScope}`, subj ?? []),
    live: {
      lessons: lessonCount('published'), questions: questionCount('published'),
      // Simulados atravessam disciplinas: quem tem escopo (professor) não os vê.
      exams: subj ? 0 : count("SELECT COUNT(*) n FROM exams WHERE status = 'published'"),
      archivedLessons: lessonCount('archived'), archivedQuestions: questionCount('archived'),
      questionsByDifficulty: {
        facil: questionCount('published', 'AND q.difficulty = ?', ['facil']),
        medio: questionCount('published', 'AND q.difficulty = ?', ['medio']),
        dificil: questionCount('published', 'AND q.difficulty = ?', ['dificil']),
      },
    },
    publishedLast7Days: count(`SELECT COUNT(*) n FROM cms_revisions WHERE status = 'published' AND publisher_id IS NOT NULL AND published_at >= ? ${revScope}`, [since, ...revArgs]),
  };
}

export interface CoverageLesson { lessonId: number; title: string; status: string; publishedQuestions: number; low: boolean }
export interface CoverageTopic { topicId: number; name: string; lessons: CoverageLesson[]; publishedLessons: number; publishedQuestions: number;
  /** Estudantes só veem tópicos com ao menos uma lição publicada que tenha questão publicada. */
  visibleToStudents: boolean; flags: string[] }
export interface CoverageSubject { subjectId: number; name: string; topics: CoverageTopic[] }

export function coverageReport(db: Db, actor: Actor): CoverageSubject[] {
  requireReports(actor);
  const subj = allowedSubjects(db, actor);
  const subjects = (subj
    ? db.prepare(`SELECT id, name FROM subjects WHERE id IN (${inList(subj)}) ORDER BY id`).all(...subj)
    : db.prepare('SELECT id, name FROM subjects ORDER BY id').all()) as { id: number; name: string }[];
  const topicsQ = db.prepare('SELECT id, name FROM topics WHERE subject_id = ? ORDER BY position, id');
  const lessonsQ = db.prepare(`
    SELECT l.id, l.title, l.status,
           (SELECT COUNT(*) FROM lesson_questions x JOIN questions q ON q.id = x.question_id WHERE x.lesson_id = l.id AND q.status = 'published') AS qs
      FROM lessons l WHERE l.topic_id = ? ORDER BY l.position, l.id`);
  return subjects.map((s) => ({
    subjectId: s.id, name: s.name,
    topics: (topicsQ.all(s.id) as { id: number; name: string }[]).map((t) => {
      const lessons = (lessonsQ.all(t.id) as { id: number; title: string; status: string; qs: number }[]).map((l) => ({
        lessonId: l.id, title: l.title, status: l.status, publishedQuestions: l.qs,
        low: l.status === 'published' && l.qs < MIN_QUESTIONS_PER_LESSON,
      }));
      const pub = lessons.filter((l) => l.status === 'published');
      const visible = pub.some((l) => l.publishedQuestions > 0);
      const flags: string[] = [];
      if (!visible) flags.push('invisible_to_students');
      if (pub.some((l) => l.low)) flags.push('low_question_count');
      return { topicId: t.id, name: t.name, lessons, publishedLessons: pub.length,
               publishedQuestions: pub.reduce((n, l) => n + l.publishedQuestions, 0), visibleToStudents: visible, flags };
    }),
  }));
}

export interface QuestionUsage { questionId: number; lessonId: number; prompt: string; difficulty: string;
  /** null = sem dados (menos de MIN_COHORT estudantes distintos). */
  students: number | null; answers: number | null; accuracyPercent: number | null; flag: 'too_hard' | 'too_easy' | null }

/**
 * Uso das questões publicadas. `students`/`answers`/`accuracy` só aparecem com coorte mínima:
 * abaixo dela nenhum número sai (evita deduzir o desempenho de uma pessoa).
 */
export function questionUsageReport(db: Db, actor: Actor, opts: { lessonId?: number; limit?: number; offset?: number } = {}): { minCohort: number; items: QuestionUsage[] } {
  requireReports(actor);
  const subj = allowedSubjects(db, actor);
  const where = ["q.status = 'published'"]; const args: number[] = [];
  if (subj) { where.push(`t.subject_id IN (${inList(subj)})`); args.push(...subj); }
  if (opts.lessonId !== undefined) { where.push('q.lesson_id = ?'); args.push(opts.lessonId); }
  const rows = db.prepare(`
    SELECT q.id, q.lesson_id, q.prompt, q.difficulty,
           (SELECT COUNT(DISTINCT e.user_id) FROM answer_events e WHERE e.question_id = q.id) AS students,
           (SELECT COUNT(*) FROM answer_events e WHERE e.question_id = q.id) AS answers,
           (SELECT COALESCE(SUM(e.is_correct), 0) FROM answer_events e WHERE e.question_id = q.id) AS correct
      FROM questions q JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id
     WHERE ${where.join(' AND ')} ORDER BY q.id LIMIT ? OFFSET ?`)
    .all(...args, opts.limit ?? 50, opts.offset ?? 0) as { id: number; lesson_id: number; prompt: string; difficulty: string; students: number; answers: number; correct: number }[];
  return {
    minCohort: MIN_COHORT,
    items: rows.map((r) => {
      const ok = r.students >= MIN_COHORT;
      const pct = ok ? Math.round((r.correct * 100) / r.answers) : null;
      return { questionId: r.id, lessonId: r.lesson_id, prompt: r.prompt, difficulty: r.difficulty,
        students: ok ? r.students : null, answers: ok ? r.answers : null, accuracyPercent: pct,
        flag: pct === null ? null : pct < 20 ? 'too_hard' : pct > 95 ? 'too_easy' : null };
    }),
  };
}
