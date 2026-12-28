import type { Db } from '../../db/connection';
import type { Confidence, Difficulty, MasteryResponse, MasteryState, TopicMastery } from '../../../shared/api';
import { daysBetween } from '../../lib/time';
import { retrievability } from '../review/schedule';
import { PEDAGOGY_VERSION } from './config';
import { MASTERY_STATES, computeMastery, type MasteryEvent } from './mastery';

/** Domínio de cada tópico do objetivo, calculado na hora a partir do registro de respostas. */
export function getMastery(db: Db, userId: number, goalId: number, today: string): MasteryResponse {
  const topics = db
    .prepare(
      `SELECT t.id, t.slug, t.name, n.slug AS subject_slug, n.name AS subject_name
         FROM learning_paths p JOIN path_sections x ON x.path_id = p.id JOIN path_stages g ON g.section_id = x.id
         JOIN curriculum_nodes t ON t.id = g.node_id JOIN curriculum_nodes n ON n.id = x.node_id
        WHERE p.goal_id = ? AND p.status = 'published' ORDER BY x.position, g.position, t.id`,
    )
    .all(goalId) as { id: number; slug: string; name: string; subject_slug: string; subject_name: string }[];

  const bank = new Map<number, { size: number; diffs: Set<Difficulty> }>();
  for (const r of db
    .prepare('SELECT l.topic_id, q.difficulty FROM questions q JOIN lessons l ON l.id = q.lesson_id')
    .all() as { topic_id: number; difficulty: Difficulty }[]) {
    const b = bank.get(r.topic_id) ?? { size: 0, diffs: new Set<Difficulty>() };
    b.size++; b.diffs.add(r.difficulty);
    bank.set(r.topic_id, b);
  }

  const events = new Map<number, MasteryEvent[]>();
  for (const r of db
    .prepare(
      `SELECT topic_id, question_id, is_correct, difficulty, confidence, local_date, answered_at, option_count
         FROM answer_events WHERE user_id = ? AND format <> 'open_text' /* autoavaliação não é evidência de domínio */ ORDER BY answered_at, id`,
    )
    .all(userId) as {
    topic_id: number; question_id: number; is_correct: number; difficulty: Difficulty;
    confidence: Confidence | null; local_date: string; answered_at: string; option_count: number | null;
  }[]) {
    const list = events.get(r.topic_id) ?? [];
    list.push({
      questionId: r.question_id, correct: r.is_correct === 1, difficulty: r.difficulty,
      confidence: r.confidence, localDate: r.local_date, answeredAt: r.answered_at, optionCount: r.option_count,
    });
    events.set(r.topic_id, list);
  }

  const due = new Map<number, { dueNow: number; overdue: number; retention: number | null }>();
  const items = db
    .prepare(
      `SELECT l.topic_id, r.due_date, r.stability, r.last_reviewed_on
         FROM review_items r JOIN questions q ON q.id = r.question_id JOIN lessons l ON l.id = q.lesson_id
        WHERE r.user_id = ?`,
    )
    .all(userId) as { topic_id: number; due_date: string; stability: number; last_reviewed_on: string }[];
  const sums = new Map<number, { dueNow: number; overdue: number; r: number; n: number }>();
  for (const it of items) {
    const a = sums.get(it.topic_id) ?? { dueNow: 0, overdue: 0, r: 0, n: 0 };
    if (it.due_date <= today) a.dueNow++;
    if (it.due_date < today) a.overdue++;
    a.r += retrievability(daysBetween(it.last_reviewed_on, today), it.stability);
    a.n++;
    sums.set(it.topic_id, a);
  }
  for (const [id, a] of sums) due.set(id, { dueNow: a.dueNow, overdue: a.overdue, retention: a.n ? a.r / a.n : null });

  const summary = Object.fromEntries(MASTERY_STATES.map((s) => [s, 0])) as Record<MasteryState, number>;
  // Tópico planejado (sem questão publicada e sem resposta do aluno) não existe para ele; o que ele já respondeu continua contando.
  const out: TopicMastery[] = topics.filter((t) => (bank.get(t.id)?.size ?? 0) > 0 || (events.get(t.id) ?? []).length > 0).map((t) => {
    const b = bank.get(t.id) ?? { size: 0, diffs: new Set<Difficulty>() };
    const m = computeMastery(events.get(t.id) ?? [], {
      today, bankSize: b.size, availableDifficulties: [...b.diffs],
      dueNow: due.get(t.id)?.dueNow ?? 0, overdue: due.get(t.id)?.overdue ?? 0,
      retention: due.get(t.id)?.retention ?? null,
    });
    summary[m.state]++;
    return { topicId: t.id, slug: t.slug, name: t.name, subjectSlug: t.subject_slug, subjectName: t.subject_name, ...m };
  });
  return { version: PEDAGOGY_VERSION, date: today, summary, topics: out };
}
