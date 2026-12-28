import type { Db } from '../../db/connection';
import type { XpSummary } from '../../../shared/api';
import { summarize } from './levels';

export type XpKind = 'question_first_correct' | 'lesson_first_pass' | 'review_correct';

/**
 * Concede XP uma única vez por (usuário, tipo, referência). Retorna o XP efetivamente
 * concedido (0 se já havia sido concedido). Quem garante a unicidade é o banco.
 */
export function awardXp(db: Db, userId: number, kind: XpKind, refId: number, amount: number, now = new Date()): number {
  if (amount <= 0) return 0;
  const r = db
    .prepare('INSERT OR IGNORE INTO xp_events (user_id, kind, ref_id, amount, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(userId, kind, refId, amount, now.toISOString());
  return Number(r.changes) === 1 ? amount : 0;
}

export function totalXp(db: Db, userId: number): number {
  const row = db.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM xp_events WHERE user_id = ?').get(userId) as { t: number };
  return row.t;
}

export function getXpSummary(db: Db, userId: number): XpSummary {
  return summarize(totalXp(db, userId));
}
