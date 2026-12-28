import type { Db } from '../../db/connection';
import type { TrailResponse, TrailSubject, XpSummary } from '../../../shared/api';
import { getCatalog, getSubjectMap } from '../content/catalog';
import { getXpSummary } from '../xp/service';
import { computeTrail, pickNext, type ProgressMap } from './trail';

export function loadProgress(db: Db, userId: number): Map<number, { bestPercent: number; completed: boolean }> {
  const rows = db
    .prepare('SELECT lesson_id, best_percent, completed_at FROM user_lesson_progress WHERE user_id = ?')
    .all(userId) as { lesson_id: number; best_percent: number; completed_at: string | null }[];
  return new Map(rows.map((r) => [r.lesson_id, { bestPercent: r.best_percent, completed: r.completed_at !== null }]));
}

export function openAttemptLessonIds(db: Db, userId: number): Set<number> {
  const rows = db
    .prepare("SELECT lesson_id FROM attempts WHERE user_id = ? AND kind = 'lesson' AND finished_at IS NULL")
    .all(userId) as { lesson_id: number }[];
  return new Set(rows.map((r) => r.lesson_id));
}

export function buildTrail(db: Db, userId: number, goalId: number, progress: ProgressMap = loadProgress(db, userId)): TrailSubject[] {
  return computeTrail(getCatalog(db, goalId), progress);
}

export function buildTrailResponse(
  db: Db,
  userId: number,
  goal: TrailResponse['goal'],
): TrailResponse & { xp: XpSummary } {
  const subjects = buildTrail(db, userId, goal.id);
  return {
    goal,
    subjects,
    next: pickNext(subjects, openAttemptLessonIds(db, userId)),
    xp: getXpSummary(db, userId),
    map: getSubjectMap(db, goal.id, new Set(subjects.map((s) => s.slug))),
  };
}
