/** Calendário de revisão espaçada de cada questão, por aluno. Não conhece lição, prova nem tela: recebe uma resposta e reagenda. */
import type { Db } from '../../db/connection';
import type { Confidence, Difficulty } from '../../../shared/api';
import { addDays, daysBetween } from '../../lib/time';
import { estimateMultiplier, initialStability, intervalFor, nextState, type Personalization } from './schedule';

export interface ItemRow {
  stability: number;
  interval_days: number;
  due_date: string;
  lapses: number;
  last_reviewed_on: string;
}

export interface ScheduleInput {
  userId: number;
  questionId: number;
  correct: boolean;
  confidence: Confidence | null;
  today: string;
  now: Date;
}

export interface ScheduleResult {
  stabilityBefore: number;
  stabilityAfter: number;
  intervalDays: number;
  dueDate: string;
  /** false: o contato já tinha acontecido hoje; nada foi alterado. */
  changed: boolean;
}

/** Personalização atual do aluno: estimada das suas próprias revisões. */
export function getPersonalization(db: Db, userId: number): Personalization {
  const rows = db
    .prepare('SELECT elapsed_days, stability_before, is_correct, option_count FROM srs_observations WHERE user_id = ?')
    .all(userId) as { elapsed_days: number; stability_before: number; is_correct: number; option_count: number }[];
  return estimateMultiplier(
    rows.map((r) => ({ elapsedDays: r.elapsed_days, stabilityBefore: r.stability_before, correct: r.is_correct === 1, optionCount: r.option_count })),
  );
}

/**
 * Atualiza o calendário de revisão após QUALQUER resposta (lição ou revisão).
 * Só o PRIMEIRO contato do dia com cada questão atualiza a agenda: refazer a mesma questão
 * logo depois de ver a resposta é memória de curto prazo, não recuperação.
 */
export function scheduleAfterAnswer(db: Db, a: ScheduleInput): ScheduleResult {
  const item = db
    .prepare('SELECT stability, interval_days, due_date, lapses, last_reviewed_on FROM review_items WHERE user_id = ? AND question_id = ?')
    .get(a.userId, a.questionId) as unknown as ItemRow | undefined;
  const mult = getPersonalization(db, a.userId).multiplier;

  if (!item) {
    const stability = initialStability(a.correct, a.confidence);
    const intervalDays = intervalFor(stability, mult);
    const dueDate = addDays(a.today, intervalDays);
    db.prepare(
      `INSERT INTO review_items (user_id, question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(a.userId, a.questionId, stability, intervalDays, dueDate, a.correct ? 0 : 1, a.today, a.now.toISOString());
    return { stabilityBefore: stability, stabilityAfter: stability, intervalDays, dueDate, changed: true };
  }

  if (item.last_reviewed_on >= a.today) {
    return { stabilityBefore: item.stability, stabilityAfter: item.stability, intervalDays: item.interval_days, dueDate: item.due_date, changed: false };
  }

  const { difficulty, options } = db.prepare(`SELECT difficulty, CASE json_extract(interaction, '$.format') WHEN 'true_false' THEN 2 ELSE MAX(2, MIN(5, COALESCE((SELECT NULLIF(COUNT(*), 0) FROM question_options o WHERE o.question_id = q.id), 5))) END AS options FROM questions q WHERE id = ?`).get(a.questionId) as { difficulty: Difficulty; options: number };
  const elapsed = daysBetween(item.last_reviewed_on, a.today);
  const n = nextState({
    stability: item.stability, lapses: item.lapses, elapsedDays: elapsed, correct: a.correct,
    confidence: a.confidence, difficulty,
  });
  if (!(a.correct && a.confidence === 'chute')) {
    db.prepare(
      `INSERT OR IGNORE INTO srs_observations (user_id, question_id, local_date, elapsed_days, stability_before, retrievability, is_correct, option_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(a.userId, a.questionId, a.today, elapsed, item.stability, n.retrievabilityAtReview, a.correct ? 1 : 0, options);
  }
  const intervalDays = intervalFor(n.stability, mult);
  const dueDate = addDays(a.today, intervalDays);
  db.prepare(
    `UPDATE review_items SET stability = ?, interval_days = ?, due_date = ?, lapses = ?, reps = reps + 1,
            last_reviewed_on = ?, updated_at = ? WHERE user_id = ? AND question_id = ?`,
  ).run(n.stability, intervalDays, dueDate, n.lapses, a.today, a.now.toISOString(), a.userId, a.questionId);
  return { stabilityBefore: item.stability, stabilityAfter: n.stability, intervalDays, dueDate, changed: true };
}
