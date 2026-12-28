import { transaction, type Db } from '../../db/connection';
import type { AnswerSignals, ReviewFeedback, ReviewItem, ReviewQueue } from '../../../shared/api';
import { answeredQuestion, questionViews } from '../learning/questions';
import { badRequest, conflict, notFound } from '../../http/errors';
import { localDate } from '../../lib/time';
import { applyAnswer } from '../answers/apply';
import { setAnswerXp } from '../answers/registry';
import { SRS } from '../pedagogy/config';
import { XP_REVIEW_CORRECT } from '../xp/levels';
import { awardXp } from '../xp/service';
import { getPersonalization, type ItemRow } from './agenda';

/** Máximo de itens por sessão de revisão (o restante continua vencido para depois). */
export const REVIEW_SESSION_SIZE = 20;

const round1 = (x: number) => Math.round(x * 10) / 10;

const GOAL_FILTER = `
  FROM review_items r
  JOIN questions q ON q.id = r.question_id
  JOIN lessons l ON l.id = q.lesson_id
  JOIN curriculum_nodes t ON t.id = l.topic_id
 WHERE r.user_id = ? AND l.id IN (SELECT lesson_id FROM goal_lessons WHERE goal_id = ?)
   AND q.status = 'published' AND l.status = 'published' AND t.status = 'published'`;

/** Lições do objetivo com ao menos uma revisão vencida. */
export function dueLessonIds(db: Db, userId: number, goalId: number, today: string): Set<number> {
  return new Set((db.prepare(`SELECT DISTINCT l.id ${GOAL_FILTER} AND r.due_date <= ?`).all(userId, goalId, today) as { id: number }[]).map((r) => r.id));
}

export function countDue(db: Db, userId: number, goalId: number, today: string): number {
  return (db.prepare(`SELECT COUNT(*) c ${GOAL_FILTER} AND r.due_date <= ?`).get(userId, goalId, today) as { c: number }).c;
}

export function getQueue(db: Db, userId: number, goalId: number, timezone: string, now: Date): ReviewQueue {
  const today = localDate(now, timezone);
  const rows = db
    .prepare(
      `SELECT q.id, r.stability, r.due_date, t.name AS topic_name
       ${GOAL_FILTER} AND r.due_date <= ?
       ORDER BY r.due_date, r.stability, q.id LIMIT ?`,
    )
    .all(userId, goalId, today, REVIEW_SESSION_SIZE) as {
    id: number; stability: number; due_date: string; topic_name: string;
  }[];

  const views = new Map(questionViews(db, rows.map((r) => r.id)).map((q) => [q.id, q]));
  const items: ReviewItem[] = rows.map((r) => ({
    question: views.get(r.id)!,
    stabilityDays: round1(r.stability),
    dueDate: r.due_date,
    topicName: r.topic_name,
  }));
  const pz = getPersonalization(db, userId);
  return {
    date: today,
    dueCount: countDue(db, userId, goalId, today),
    items,
    personalization: { ...pz, targetRetention: SRS.targetRetention },
  };
}

/** Corrige uma questão da revisão no servidor. Idempotente por (usuário, questão, dia). */
export function answerReview(
  db: Db,
  user: { id: number; timezone: string },
  goalId: number,
  questionId: number,
  position: number,
  now: Date,
  signals: AnswerSignals = {},
): ReviewFeedback {
  const today = localDate(now, user.timezone);

  const item = db
    .prepare(`SELECT r.stability, r.interval_days, r.due_date, r.lapses, r.last_reviewed_on ${GOAL_FILTER} AND r.question_id = ?`)
    .get(user.id, goalId, questionId) as unknown as ItemRow | undefined;
  if (!item) throw notFound('Esta questão não está na sua revisão.');

  const q = db.prepare('SELECT explanation FROM questions WHERE id = ?').get(questionId) as { explanation: string };
  const options = db
    .prepare('SELECT position, is_correct FROM question_options WHERE question_id = ?')
    .all(questionId) as { position: number; is_correct: number }[];
  const correctPosition = options.find((o) => o.is_correct === 1)!.position;

  const prior = db
    .prepare(`SELECT json_extract(a.response, '$.position') AS selected_position, a.question_version, a.is_correct, r.stability_after, r.interval_after, r.due_date_after, a.xp_earned
                FROM answers a JOIN attempts t ON t.id = a.attempt_id JOIN answer_reviews r ON r.answer_id = a.id
               WHERE t.kind = 'review' AND t.user_id = ? AND t.local_date = ? AND a.question_id = ?`)
    .get(user.id, today, questionId) as
    | { selected_position: number; question_version: number | null; is_correct: number; stability_after: number; interval_after: number; due_date_after: string; xp_earned: number }
    | undefined;
  const feedback = (
    p: { selected_position: number; is_correct: number; stability_after: number; interval_after: number; due_date_after: string; xp_earned: number },
    already: boolean,
  ): ReviewFeedback => ({
    questionId,
    selectedPosition: p.selected_position,
    correct: p.is_correct === 1,
    correctPosition,
    explanation: q.explanation,
    xpEarned: p.xp_earned,
    alreadyAnswered: already,
    stabilityDays: round1(p.stability_after),
    intervalDays: p.interval_after,
    nextDueDate: p.due_date_after,
  });
  if (prior) { const { data } = answeredQuestion(db, questionId, prior.question_version); return { ...feedback(prior, true), correctPosition: data.correct, explanation: data.explanation }; }

  if (item.due_date > today) throw conflict('not_due', 'Esta questão ainda não está para revisão.');
  const chosen = options.find((o) => o.position === position);
  if (!chosen) throw badRequest('invalid_option', 'Alternativa inválida.');
  const correct = chosen.is_correct === 1;

  return transaction(db, () => {
    // A revisão de um dia é UMA tentativa: a mesma questão não entra duas vezes nela.
    db.prepare("INSERT OR IGNORE INTO attempts (user_id, kind, local_date, started_at) VALUES (?, 'review', ?, ?)").run(user.id, today, now.toISOString());
    const attemptId = (db.prepare("SELECT id FROM attempts WHERE user_id = ? AND kind = 'review' AND local_date = ?").get(user.id, today) as { id: number }).id;
    const { id, schedule } = applyAnswer(db, { attemptId, userId: user.id, questionId, format: 'multiple_choice', response: { position }, grade: { correct }, localDate: today, now, ...signals });
    const s = schedule!;
    db.prepare('INSERT INTO answer_reviews (answer_id, stability_before, stability_after, interval_after, due_date_after) VALUES (?, ?, ?, ?, ?)').run(id, s.stabilityBefore, s.stabilityAfter, s.intervalDays, s.dueDate);
    const xp = correct ? awardXp(db, user.id, 'review_correct', id, XP_REVIEW_CORRECT, now) : 0;
    if (xp) setAnswerXp(db, id, xp);
    return feedback(
      {
        selected_position: position, is_correct: correct ? 1 : 0, stability_after: s.stabilityAfter,
        interval_after: s.intervalDays, due_date_after: s.dueDate, xp_earned: xp,
      },
      false,
    );
  });
}
