/**
 * Simulado do estudante: prova cronometrada.
 * - O PRAZO é do servidor (deadline_at gravado no início): recarregar, fechar ou mexer no relógio do aparelho não dá tempo.
 * - As questões são congeladas no início; editar o simulado não altera a prova de quem já começou.
 * - Nada de gabarito, explicação ou "certo/errado" sai daqui antes do fim.
 * - Prova vencida é encerrada no primeiro acesso, com a data do PRAZO (não a do acesso).
 */
import type { ExamListItem, ExamResult, ExamSession, OpenExam } from '../../../shared/api';
import { transaction, type Db } from '../../db/connection';
import { HttpError, badRequest, conflict, notFound } from '../../http/errors';
import { localDate } from '../../lib/time';
import { showBlanks, type InteractionResponse } from '../../../shared/interactions';
import { gradeQuestion, readAnswer } from '../answers/grade';
import { recordSlot, reserveSlots, saveSlot } from '../answers/registry';
import { getActiveGoal } from '../goals/service';
import { answeredQuestion, questionViews } from '../learning/questions';
import { scheduleAfterAnswer } from '../review/agenda';
import { recordStudy } from '../study/service';
import { XP_FIRST_CORRECT } from '../xp/levels';
import { awardXp } from '../xp/service';

interface Actor { id: number; timezone: string }
interface Attempt { id: number; exam_id: number; title: string; started_at: string; deadline_at: string; finished_at: string | null; finish_reason: 'submitted' | 'timeout' | null; correct_count: number | null; total: number | null; xp_answers: number }

/** Folga só para a resposta que saiu do aparelho no último segundo e demorou a chegar. */
const GRACE_MS = 5_000;

const load = (db: Db, userId: number, id: number): Attempt => {
  const a = db.prepare('SELECT a.*, e.title FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE a.id = ? AND a.user_id = ? AND a.kind = \'exam\'').get(id, userId) as unknown as Attempt | undefined;
  if (!a) throw notFound('Simulado não encontrado.'); // também para tentativa de outra pessoa
  return a;
};
const expired = (a: Attempt, now: Date) => now.getTime() > Date.parse(a.deadline_at) + GRACE_MS;

/** Corrige e encerra. Idempotente: quem chegar depois encontra a prova já encerrada. */
function close(db: Db, user: Actor, id: number, now: Date): void {
  transaction(db, () => {
    const a = load(db, user.id, id); if (a.finished_at) return;
    const late = now.getTime() > Date.parse(a.deadline_at); const at = late ? new Date(a.deadline_at) : now; const day = localDate(at, user.timezone);
    // Questão despublicada durante a prova é anulada: não conta no total.
    // Corrige pela versão que estava na prova: editar a questão no meio não muda o que a pessoa leu nem o gabarito dela.
    const rows = (db.prepare(`SELECT x.id, x.question_id q, x.question_version v, x.response s
      FROM answers x JOIN questions q ON q.id = x.question_id AND q.status = 'published' WHERE x.attempt_id = ? ORDER BY x.position`).all(id) as { id: number; q: number; v: number | null; s: string | null }[]).map((r) => { const d = answeredQuestion(db, r.q, r.v).data; return { ...r, g: r.s === null ? null : gradeQuestion(d, { format: d.interaction?.format ?? 'multiple_choice', response: JSON.parse(r.s) }) }; });
    let correct = 0; let xp = 0;
    for (const r of rows) {
      const ok = r.g?.correct === true; if (ok) correct++;
      recordSlot(db, r.id, { userId: user.id, questionId: r.q, correct: ok, score: r.g?.score ?? (ok ? 1 : 0), blank: r.s === null, localDate: day, now: at });
      if (r.s === null) continue; // em branco vale zero na nota, mas não é evidência do que a pessoa sabe
      if (ok) xp += awardXp(db, user.id, 'question_first_correct', r.q, XP_FIRST_CORRECT, at);
      scheduleAfterAnswer(db, { userId: user.id, questionId: r.q, correct: ok, confidence: null, today: day, now: at });
      recordStudy(db, user.id, day);
    }
    db.prepare('UPDATE attempts SET finished_at = ?, finish_reason = ?, correct_count = ?, total = ?, xp_answers = ? WHERE id = ?').run(at.toISOString(), late ? 'timeout' : 'submitted', correct, rows.length, xp, id);
  });
}
function closeExpired(db: Db, user: Actor, now: Date): void {
  for (const a of db.prepare('SELECT a.*, NULL title FROM attempts a WHERE user_id = ? AND kind = \'exam\' AND finished_at IS NULL').all(user.id) as unknown as Attempt[]) if (expired(a, now)) close(db, user, a.id, now);
}

/** Simulados publicados cujas questões são todas do objetivo ativo da pessoa e que ainda têm questão no ar. */
export function listExams(db: Db, user: Actor, now: Date): ExamListItem[] {
  closeExpired(db, user, now);
  const goal = getActiveGoal(db, user.id, user.timezone, now); if (!goal) throw conflict('no_goal', 'Escolha um objetivo primeiro.');
  const rows = db.prepare(`SELECT e.id, e.title, e.description, e.duration_minutes d,
      (SELECT COUNT(*) FROM exam_questions eq JOIN questions q ON q.id = eq.question_id WHERE eq.exam_id = e.id AND q.status = 'published') n
    FROM exams e WHERE e.status = 'published' AND NOT EXISTS (SELECT 1 FROM exam_questions eq JOIN questions q ON q.id = eq.question_id 
      WHERE eq.exam_id = e.id AND q.lesson_id NOT IN (SELECT lesson_id FROM goal_lessons WHERE goal_id = ?)) ORDER BY e.id DESC`).all(goal.goal.id) as { id: number; title: string; description: string; d: number; n: number }[];
  const mine = db.prepare('SELECT id, exam_id, deadline_at, finished_at, correct_count, total FROM attempts WHERE user_id = ? AND kind = \'exam\' ORDER BY id DESC').all(user.id) as { id: number; exam_id: number; deadline_at: string; finished_at: string | null; correct_count: number; total: number }[];
  return rows.filter((r) => r.n > 0 || mine.some((m) => m.exam_id === r.id)).map((r) => {
    const my = mine.filter((m) => m.exam_id === r.id); const open = my.find((m) => !m.finished_at);
    return { id: r.id, title: r.title, description: r.description, durationMinutes: r.d, questionCount: r.n, open: open ? { attemptId: open.id, deadlineAt: open.deadline_at } : null,
      history: my.filter((m) => m.finished_at).map((m) => ({ attemptId: m.id, finishedAt: m.finished_at!, correct: m.correct_count, total: m.total })) };
  });
}
export function openExam(db: Db, user: Actor, now: Date): OpenExam | null {
  closeExpired(db, user, now);
  const a = db.prepare('SELECT a.id, e.title, a.deadline_at d FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE a.user_id = ? AND a.kind = \'exam\' AND a.finished_at IS NULL ORDER BY a.deadline_at LIMIT 1').get(user.id) as { id: number; title: string; d: string } | undefined;
  return a ? { attemptId: a.id, title: a.title, deadlineAt: a.d } : null;
}

/** Começa (ou devolve a que já está em andamento: tocar duas vezes não cria duas provas). */
export function startExam(db: Db, user: Actor, examId: number, now: Date): { attemptId: number } {
  const item = listExams(db, user, now).find((e) => e.id === examId); if (!item) throw notFound('Simulado não encontrado.');
  if (item.open) return { attemptId: item.open.attemptId };
  if (item.questionCount === 0) throw conflict('exam_unavailable', 'Este simulado não está disponível agora.');
  return transaction(db, () => {
    const id = Number(db.prepare("INSERT INTO attempts (user_id, kind, exam_id, exam_version, started_at, deadline_at) SELECT ?, 'exam', id, version, ?, ? FROM exams WHERE id = ?").run(user.id, now.toISOString(), new Date(now.getTime() + item.durationMinutes * 60_000).toISOString(), examId).lastInsertRowid);
    const qs = db.prepare("SELECT eq.position p, eq.question_id q FROM exam_questions eq JOIN questions q ON q.id = eq.question_id WHERE eq.exam_id = ? AND q.status = 'published' ORDER BY eq.position").all(examId) as { p: number; q: number }[];
    reserveSlots(db, id, user.id, qs.map((x) => x.q), qs.map((x) => x.p));
    return { attemptId: id };
  });
}

export function getExam(db: Db, user: Actor, id: number, now: Date): { state: 'open'; session: ExamSession } | { state: 'finished'; result: ExamResult } {
  let a = load(db, user.id, id);
  if (!a.finished_at && expired(a, now)) { close(db, user, id, now); a = load(db, user.id, id); }
  if (a.finished_at) return { state: 'finished', result: resultOf(db, a) };
  const rows = db.prepare("SELECT question_id q, question_version v, response s, flagged f FROM answers WHERE attempt_id = ? ORDER BY position").all(id) as { q: number; v: number | null; s: string | null; f: number }[];
  const questions = questionViews(db, rows.map((r) => r.q), new Map(rows.map((r) => [r.q, r.v]))); const live = new Set(questions.map((q) => q.id));
  return { state: 'open', session: { attemptId: id, title: a.title, deadlineAt: a.deadline_at, serverNow: now.toISOString(), questions, answers: rows.filter((r) => live.has(r.q)).map((r) => { const a = r.s === null ? null : (JSON.parse(r.s) as { position?: number }); return { questionId: r.q, position: a?.position ?? null, ...(a && a.position === undefined ? { response: a as unknown as InteractionResponse } : {}), flagged: r.f === 1 }; }) } };
}

/** Grava a escolha (pode mudar até entregar; null apaga). Não diz se está certa. */
export function saveExamAnswer(db: Db, user: Actor, id: number, input: { questionId: number; position?: number | null | undefined; response?: unknown; flagged: boolean }, now: Date): void {
  const a = load(db, user.id, id);
  if (!a.finished_at && expired(a, now)) close(db, user, id, now);
  if (a.finished_at || expired(a, now)) throw new HttpError(409, 'exam_over', 'O tempo acabou ou a prova já foi entregue.');
  const slot = db.prepare('SELECT question_version v FROM answers WHERE attempt_id = ? AND question_id = ?').get(id, input.questionId) as { v: number | null } | undefined;
  if (!slot) throw badRequest('question_not_in_exam', 'A questão não faz parte desta prova.');
  const blank = (input.position ?? null) === null && (input.response ?? null) === null; const answer = blank ? null : readAnswer(answeredQuestion(db, input.questionId, slot.v).data, { position: input.position ?? undefined, response: input.response ?? undefined });
  if (!saveSlot(db, id, input.questionId, answer, input.flagged, now)) throw badRequest('question_not_in_exam', 'A questão não faz parte desta prova.');
}

export function finishExam(db: Db, user: Actor, id: number, now: Date): ExamResult {
  if (!load(db, user.id, id).finished_at) close(db, user, id, now);
  return resultOf(db, load(db, user.id, id));
}

function resultOf(db: Db, a: Attempt): ExamResult {
  const rows = (db.prepare(`SELECT x.question_id q, x.question_version v, x.response s, x.is_correct ok, sb.name subject
    FROM answers x JOIN questions q ON q.id = x.question_id JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id JOIN subjects sb ON sb.id = t.subject_id
    WHERE x.attempt_id = ? ORDER BY x.position`).all(a.id) as { q: number; v: number | null; s: string | null; ok: number | null; subject: string }[]).map((r) => ({ ...r, ...answeredQuestion(db, r.q, r.v) }));
  const counted = rows.filter((r) => r.ok !== null); const areas = new Map<string, { name: string; correct: number; total: number }>();
  for (const r of counted) { const s = areas.get(r.subject) ?? { name: r.subject, correct: 0, total: 0 }; s.total++; s.correct += r.ok!; areas.set(r.subject, s); }
  return {
    attemptId: a.id, examId: a.exam_id, title: a.title, correct: a.correct_count ?? 0, total: a.total ?? 0, blank: counted.filter((r) => r.s === null).length, annulled: rows.length - counted.length,
    percent: a.total ? Math.round(((a.correct_count ?? 0) * 100) / a.total) : 0, timeout: a.finish_reason === 'timeout', secondsUsed: Math.round((Date.parse(a.finished_at!) - Date.parse(a.started_at)) / 1000), finishedAt: a.finished_at!, xpEarned: a.xp_answers,
    subjects: [...areas.values()],
    items: rows.map((r) => ({ questionId: r.q, prompt: showBlanks(r.data.prompt), image: r.image, selected: r.said(r.s), correct: r.right, explanation: r.data.explanation, status: r.ok === null ? 'annulled' : r.s === null ? 'blank' : r.ok === 1 ? 'right' : 'wrong' })),
  };
}
