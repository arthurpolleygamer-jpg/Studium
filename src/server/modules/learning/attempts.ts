import { transaction, type Db } from '../../db/connection';
import type { AnswerFeedback, AnswerSignals, AttemptResult, Mistake, AttemptStart } from '../../../shared/api';
import { HttpError, badRequest, conflict, notFound } from '../../http/errors';
import { localDate } from '../../lib/time';
import { applyAnswer } from '../answers/apply';
import { publishedPathId } from '../curriculum/paths';
import { getActiveGoal } from '../goals/service';
import { XP_FIRST_CORRECT, levelForXp } from '../xp/levels';
import { awardXp, getXpSummary, totalXp } from '../xp/service';
import { buildTrail, openAttemptLessonIds } from './progress';
import { answeredQuestion, questionViews } from './questions';
import { PASS_PERCENT, findLesson, isPassing, pickNext } from './trail';

interface AttemptRow {
  id: number;
  user_id: number;
  lesson_id: number;
  finished_at: string | null;
  correct_count: number | null;
  total: number | null;
  passed: number | null;
  xp_answers: number;
  xp_bonus: number;
}

interface Actor {
  id: number;
  timezone: string;
}

function ownedAttempt(db: Db, userId: number, attemptId: number): AttemptRow {
  const row = db.prepare("SELECT * FROM attempts WHERE id = ? AND user_id = ? AND kind = 'lesson'").get(attemptId, userId) as unknown as
    | AttemptRow
    | undefined;
  // 404 (e não 403) também para tentativa de OUTRO usuário: não revela que ela existe.
  if (!row) throw notFound('Tentativa não encontrada.');
  return row;
}

/** Lição arquivada depois de iniciada: o aluno não segue nela (o que já respondeu fica guardado). */
function assertLessonAvailable(db: Db, lessonId: number): void {
  const l = db.prepare('SELECT status FROM lessons WHERE id = ?').get(lessonId) as { status: string } | undefined;
  if (l?.status !== 'published') throw conflict('lesson_unavailable', 'Esta lição não está mais disponível.');
}

function feedbackFor(db: Db, attemptId: number, questionId: number): AnswerFeedback | null {
  const row = db.prepare("SELECT json_extract(response, '$.position') p, is_correct, xp_earned, question_version v FROM answers WHERE attempt_id = ? AND question_id = ?").get(attemptId, questionId) as { p: number; is_correct: number; xp_earned: number; v: number | null } | undefined;
  if (!row) return null;
  const { data } = answeredQuestion(db, questionId, row.v);
  return { questionId, selectedPosition: row.p, correct: row.is_correct === 1, correctPosition: data.correct, explanation: data.explanation, xpEarned: row.xp_earned, alreadyAnswered: true };
}

/** Inicia a tentativa de uma lição, ou retoma a que estiver aberta. */
export function startAttempt(db: Db, user: Actor, lessonId: number, now = new Date()): AttemptStart {
  const active = getActiveGoal(db, user.id, user.timezone, now);
  if (!active) throw conflict('no_goal', 'Escolha um objetivo primeiro.');

  const trail = buildTrail(db, user.id, active.goal.id);
  const found = findLesson(trail, lessonId);
  // Lição de outro objetivo ou inexistente: 404 igual, sem diferenciar.
  if (!found) throw notFound('Lição não encontrada.');
  if (found.lesson.status === 'locked') {
    throw conflict('lesson_locked', 'Conclua as lições anteriores para liberar esta.');
  }

  let attemptId = (
    db
      .prepare("SELECT id FROM attempts WHERE user_id = ? AND lesson_id = ? AND kind = 'lesson' AND finished_at IS NULL")
      .get(user.id, lessonId) as { id: number } | undefined
  )?.id;
  if (attemptId === undefined) {
    const r = db.prepare("INSERT INTO attempts (user_id, kind, lesson_id, lesson_version, path_id, started_at) SELECT ?, 'lesson', id, version, ?, ? FROM lessons WHERE id = ?").run(user.id, publishedPathId(db, active.goal.id), now.toISOString(), lessonId);
    attemptId = Number(r.lastInsertRowid);
  }

  const ids = (db.prepare("SELECT id FROM questions WHERE lesson_id = ? AND status = 'published' ORDER BY position").all(lessonId) as { id: number }[]).map((r) => r.id);
  // O que já foi respondido aparece como era; o resto, como está publicado agora.
  const versions = new Map((db.prepare('SELECT question_id q, question_version v FROM answers WHERE attempt_id = ?').all(attemptId) as { q: number; v: number | null }[]).map((r) => [r.q, r.v]));
  const questions = questionViews(db, ids, versions);

  const answered = ids
    .map((q) => feedbackFor(db, attemptId!, q))
    .filter((f): f is AnswerFeedback => f !== null);

  return {
    attemptId,
    lesson: {
      id: lessonId,
      title: found.lesson.title,
      topicName: found.topic.name,
      subjectName: found.subject.name,
    },
    passPercent: PASS_PERCENT,
    questions,
    answered,
  };
}

/** Registra uma resposta, corrige no servidor e concede XP (uma vez por questão, por usuário). */
export function answerQuestion(
  db: Db,
  user: Actor,
  attemptId: number,
  questionId: number,
  position: number,
  now = new Date(),
  signals: AnswerSignals = {},
): AnswerFeedback {
  const userId = user.id;
  const attempt = ownedAttempt(db, userId, attemptId);
  if (attempt.finished_at) throw conflict('attempt_finished', 'Esta tentativa já foi finalizada.');
  assertLessonAvailable(db, attempt.lesson_id);

  const question = db
    .prepare("SELECT id, explanation FROM questions WHERE id = ? AND lesson_id = ? AND status = 'published'")
    .get(questionId, attempt.lesson_id) as { id: number; explanation: string } | undefined;
  if (!question) throw badRequest('question_not_in_lesson', 'A questão não pertence a esta lição.');

  const options = db
    .prepare('SELECT position, is_correct FROM question_options WHERE question_id = ?')
    .all(questionId) as { position: number; is_correct: number }[];
  const chosen = options.find((o) => o.position === position);
  if (!chosen) throw badRequest('invalid_option', 'Alternativa inválida.');
  const correctPosition = options.find((o) => o.is_correct === 1)!.position;

  // Reenvio (ex.: rede instável): devolve o que já foi registrado, sem trocar a resposta
  // nem conceder XP de novo.
  const previous = feedbackFor(db, attemptId, questionId);
  if (previous) return previous;

  const correct = chosen.is_correct === 1;
  const xp = transaction(db, () => {
    const earned = correct ? awardXp(db, userId, 'question_first_correct', questionId, XP_FIRST_CORRECT, now) : 0;
    // Toda resposta alimenta a revisão espaçada, o dia de estudo (sequência / meta diária) e o registro único.
    applyAnswer(db, { attemptId, userId, questionId, format: 'multiple_choice', response: { position }, grade: { correct }, localDate: localDate(now, user.timezone), now, xpEarned: earned, ...signals });
    if (earned) db.prepare('UPDATE attempts SET xp_answers = xp_answers + ? WHERE id = ?').run(earned, attemptId);
    return earned;
  });

  return {
    questionId,
    selectedPosition: position,
    correct,
    correctPosition,
    explanation: question.explanation,
    xpEarned: xp,
    alreadyAnswered: false,
  };
}

/** Finaliza a tentativa: calcula a nota, aprova (ou não), concede o bônus e atualiza a trilha. */
/** O que a pessoa errou numa tentativa. Só depois de concluída: antes disso, seria uma cola. */
export function attemptMistakes(db: Db, userId: number, attemptId: number): Mistake[] {
  if (!ownedAttempt(db, userId, attemptId).finished_at) throw conflict('attempt_open', 'Conclua a lição para ver o que errou.');
  const rows = db.prepare("SELECT a.question_id q, a.question_version v, json_extract(a.response, '$.position') p FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.attempt_id = ? AND a.is_correct = 0 ORDER BY q.position, q.id").all(attemptId) as { q: number; v: number | null; p: number }[];
  return rows.map((r) => { const { data, image, label } = answeredQuestion(db, r.q, r.v); return { questionId: r.q, prompt: data.prompt, explanation: data.explanation, image, selected: label(r.p)!, correct: label(data.correct)! }; });
}

export function finishAttempt(db: Db, user: Actor, attemptId: number, now = new Date()): AttemptResult {
  const attempt = ownedAttempt(db, user.id, attemptId);
  const active = getActiveGoal(db, user.id, user.timezone, now);
  if (!active) throw conflict('no_goal', 'Escolha um objetivo primeiro.');

  const mistakes = () =>
    (
      db
        .prepare('SELECT question_id FROM answers WHERE attempt_id = ? AND is_correct = 0 ORDER BY question_id')
        .all(attemptId) as { question_id: number }[]
    ).map((r) => r.question_id);

  const result = (opts: { starsLit: AttemptResult['starsLit']; unlocked: AttemptResult['unlocked'] }, a: AttemptRow): AttemptResult => {
    const trail = buildTrail(db, user.id, active.goal.id);
    const total = totalXp(db, user.id);
    const attemptXp = a.xp_answers + a.xp_bonus;
    const correct = a.correct_count ?? 0;
    const count = a.total ?? 0;
    return {
      attemptId,
      lessonId: a.lesson_id,
      correct,
      total: count,
      percent: count ? Math.floor((correct * 100) / count) : 0,
      passed: a.passed === 1,
      passPercent: PASS_PERCENT,
      xp: { answers: a.xp_answers, lessonBonus: a.xp_bonus, total: attemptXp },
      summary: getXpSummary(db, user.id),
      leveledUp: levelForXp(Math.max(0, total - attemptXp)) < levelForXp(total),
      starsLit: opts.starsLit,
      unlocked: opts.unlocked,
      mistakeQuestionIds: mistakes(),
      next: pickNext(trail, openAttemptLessonIds(db, user.id)),
    };
  };

  // Chamada repetida: devolve o resultado já gravado (idempotente), sem eventos novos.
  if (attempt.finished_at) return result({ starsLit: [], unlocked: [] }, attempt);

  assertLessonAvailable(db, attempt.lesson_id);
  const questionCount = (db.prepare("SELECT COUNT(*) c FROM questions WHERE lesson_id = ? AND status = 'published'").get(attempt.lesson_id) as { c: number }).c;
  // Só conta respostas de questões ainda publicadas (uma questão arquivada no meio da tentativa sai da nota).
  const stats = db
    .prepare(
      `SELECT COUNT(*) AS answered, COALESCE(SUM(a.is_correct), 0) AS correct
         FROM answers a JOIN questions q ON q.id = a.question_id
        WHERE a.attempt_id = ? AND q.status = 'published'`,
    )
    .get(attemptId) as { answered: number; correct: number };
  if (stats.answered < questionCount) {
    throw new HttpError(409, 'attempt_incomplete', 'Responda todas as questões antes de finalizar.', [
      { field: 'answered', message: `${stats.answered} de ${questionCount}` },
    ]);
  }

  const lesson = db.prepare('SELECT xp_reward FROM lessons WHERE id = ?').get(attempt.lesson_id) as { xp_reward: number };
  const passed = isPassing(stats.correct, questionCount);
  const percent = Math.floor((stats.correct * 100) / questionCount);

  const before = buildTrail(db, user.id, active.goal.id);
  const final = transaction(db, () => {
    let bonus = 0;
    if (passed) bonus = awardXp(db, user.id, 'lesson_first_pass', attempt.lesson_id, lesson.xp_reward, now);
    db.prepare(
      `UPDATE attempts SET finished_at = ?, correct_count = ?, total = ?, passed = ?, xp_bonus = ? WHERE id = ?`,
    ).run(now.toISOString(), stats.correct, questionCount, passed ? 1 : 0, bonus, attemptId);
    db.prepare(
      `INSERT INTO user_lesson_progress (user_id, lesson_id, best_percent, attempts, completed_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(user_id, lesson_id) DO UPDATE SET
         best_percent = MAX(best_percent, excluded.best_percent),
         attempts = attempts + 1,
         completed_at = COALESCE(completed_at, excluded.completed_at)`,
    ).run(user.id, attempt.lesson_id, percent, passed ? now.toISOString() : null);
    return db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as unknown as AttemptRow;
  });

  const after = buildTrail(db, user.id, active.goal.id);
  const statusBefore = new Map(before.flatMap((s) => s.topics.map((t) => [t.id, t.status] as const)));
  const starsLit: AttemptResult['starsLit'] = [];
  const unlocked: AttemptResult['unlocked'] = [];
  for (const t of after.flatMap((s) => s.topics)) {
    const was = statusBefore.get(t.id);
    if (t.status === 'mastered' && was !== 'mastered') starsLit.push({ slug: t.slug, name: t.name });
    if (was === 'locked' && t.status !== 'locked') unlocked.push({ slug: t.slug, name: t.name });
  }
  return result({ starsLit, unlocked }, final);
}
