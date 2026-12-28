import type { Db } from '../../db/connection';

/** Registra uma questão respondida no dia local do aluno (base da meta diária e da sequência). */
export function recordStudy(db: Db, userId: number, day: string): void {
  db.prepare(
    `INSERT INTO study_days (user_id, day, answers) VALUES (?, ?, 1)
     ON CONFLICT(user_id, day) DO UPDATE SET answers = answers + 1`,
  ).run(userId, day);
}

export function loadStudyDays(db: Db, userId: number): { day: string; answers: number }[] {
  return db.prepare('SELECT day, answers FROM study_days WHERE user_id = ?').all(userId) as { day: string; answers: number }[];
}
