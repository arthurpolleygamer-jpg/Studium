import { transaction, type Db } from '../../db/connection';
import type { DailyMinutes, GoalSummary, UserGoal } from '../../../shared/api';
import { daysBetween, localDate } from '../../lib/time';

/**
 * Meta diária em questões, derivada do tempo que o estudante escolheu.
 * Premissa: ~50 s por questão (leitura + resposta + explicação). É uma conversão
 * de PLANEJAMENTO, não uma medição: a interface mostra "questões", nunca "minutos
 * estudados", porque o sistema não mede tempo real de estudo.
 */
export const DAILY_QUESTION_TARGET: Record<DailyMinutes, number> = { 5: 6, 10: 12, 20: 24 };

interface GoalRow {
  id: number;
  slug: string;
  name: string;
  description: string;
  available: number;
}

const toSummary = (r: GoalRow): GoalSummary => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  available: r.available === 1,
});

export function listGoals(db: Db): GoalSummary[] {
  const rows = db
    .prepare('SELECT id, slug, name, description, available FROM goals ORDER BY position')
    .all() as unknown as GoalRow[];
  return rows.map(toSummary);
}

export function findGoalBySlug(db: Db, slug: string): GoalSummary | null {
  const row = db
    .prepare('SELECT id, slug, name, description, available FROM goals WHERE slug = ?')
    .get(slug) as unknown as GoalRow | undefined;
  return row ? toSummary(row) : null;
}

interface UserGoalRow extends GoalRow {
  daily_minutes: DailyMinutes;
  exam_date: string | null;
}

export function getActiveGoal(db: Db, userId: number, timezone: string, now = new Date()): UserGoal | null {
  const row = db
    .prepare(
      `SELECT g.id, g.slug, g.name, g.description, g.available, ug.daily_minutes, ug.exam_date
         FROM user_goals ug JOIN goals g ON g.id = ug.goal_id
        WHERE ug.user_id = ? AND ug.active = 1`,
    )
    .get(userId) as unknown as UserGoalRow | undefined;
  if (!row) return null;
  return {
    goal: toSummary(row),
    dailyMinutes: row.daily_minutes,
    dailyQuestionTarget: DAILY_QUESTION_TARGET[row.daily_minutes],
    examDate: row.exam_date,
    daysUntilExam: row.exam_date ? daysBetween(localDate(now, timezone), row.exam_date) : null,
  };
}

/** Matricula (ou reconfigura) o usuário em um objetivo e o torna o único ativo. */
export function enroll(
  db: Db,
  userId: number,
  goalId: number,
  dailyMinutes: DailyMinutes,
  examDate: string | null,
): void {
  transaction(db, () => {
    db.prepare('UPDATE user_goals SET active = 0 WHERE user_id = ? AND goal_id <> ? AND active = 1').run(userId, goalId);
    db.prepare(
      `INSERT INTO user_goals (user_id, goal_id, daily_minutes, exam_date, active) VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(user_id, goal_id) DO UPDATE SET daily_minutes = excluded.daily_minutes,
         exam_date = excluded.exam_date, active = 1`,
    ).run(userId, goalId, dailyMinutes, examDate);
  });
}
