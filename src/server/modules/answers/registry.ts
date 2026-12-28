/**
 * Registro único de respostas: o ÚNICO lugar que grava em `answers`. Toda atividade passa por aqui.
 * - Uma resposta por questão em cada tentativa (o banco recusa a segunda): reenvio nunca duplica.
 * - Depois de corrigida, a resposta não muda (o banco recusa).
 * - Guarda a versão da questão, a dificuldade e o tópico DA ÉPOCA: editar a questão não reescreve o passado.
 * Deve ser chamado dentro da transação da atividade.
 */
import type { Db } from '../../db/connection';
import type { AnswerSignals } from '../../../shared/api';
import { encodeResponse, type AnswerFormat, type ResponseOf } from './formats';

/** certo/errado com nota de 0 a 1; `null` = aguardando correção (discursiva). */
export interface Grade { correct: boolean; score?: number }
export interface AnswerInput<F extends AnswerFormat = AnswerFormat> extends AnswerSignals {
  attemptId: number; userId: number; questionId: number; format: F; response: ResponseOf<F>; grade: Grade | null; feedback?: string;
  /** Dia no fuso do aluno. */
  localDate: string; now: Date; xpEarned?: number;
}

interface QuestionNow { version: number; difficulty: string; topic_id: number; options: number; format: AnswerFormat }
const questionNow = (db: Db, id: number): QuestionNow => {
  const q = db.prepare(`SELECT q.version, q.difficulty, l.topic_id, COALESCE(json_extract(q.interaction, '$.format'), 'multiple_choice') AS format, (SELECT COUNT(*) FROM question_options o WHERE o.question_id = q.id) AS options FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.id = ?`).get(id) as QuestionNow | undefined;
  if (!q) throw new Error(`Questão ${id} não existe.`); return q;
};
const optionCount = (format: AnswerFormat, q: QuestionNow): number | null => (format === 'multiple_choice' ? q.options : format === 'true_false' ? 2 : null);
const previousAt = (db: Db, userId: number, questionId: number): string | null => (db.prepare('SELECT MAX(recorded_at) t FROM answers WHERE user_id = ? AND question_id = ?').get(userId, questionId) as { t: string | null }).t;
const scoreOf = (g: Grade | null): number | null => (g === null ? null : (g.score ?? (g.correct ? 1 : 0)));

/** Grava uma resposta que já vale. Devolve o id. */
export function recordAnswer<F extends AnswerFormat>(db: Db, a: AnswerInput<F>): number {
  const q = questionNow(db, a.questionId); const at = a.now.toISOString();
  return Number(db.prepare(`INSERT INTO answers (attempt_id, user_id, question_id, question_version, node_id, format, response, is_correct, score, feedback, difficulty, option_count, confidence, elapsed_ms, xp_earned, answered_at, recorded_at, local_date, previous_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(a.attemptId, a.userId, a.questionId, q.version, q.topic_id, a.format, encodeResponse(a.format, a.response), a.grade === null ? null : a.grade.correct ? 1 : 0, scoreOf(a.grade), a.feedback ?? null, q.difficulty, optionCount(a.format, q),
      a.confidence ?? null, a.elapsedMs ?? null, a.xpEarned ?? 0, at, at, a.localDate, previousAt(db, a.userId, a.questionId)).lastInsertRowid);
}
export const setAnswerXp = (db: Db, id: number, xp: number): void => { db.prepare('UPDATE answers SET xp_earned = ? WHERE id = ?').run(xp, id); };

/** Corrige uma resposta que aguardava (discursiva). Uma vez só. */
export function gradeAnswer(db: Db, id: number, grade: Grade, feedback?: string): void {
  const r = db.prepare('UPDATE answers SET is_correct = ?, score = ?, feedback = COALESCE(?, feedback) WHERE id = ? AND recorded_at IS NOT NULL AND is_correct IS NULL').run(grade.correct ? 1 : 0, scoreOf(grade), feedback ?? null, id);
  if (Number(r.changes) === 0) throw new Error(`Resposta ${id} não existe, ainda não foi entregue ou já foi corrigida.`);
}

// ---- Prova: as questões são reservadas no início, a escolha pode mudar até a entrega --------------------------------------

export function reserveSlots(db: Db, attemptId: number, userId: number, questionIds: readonly number[], positions: readonly number[]): void {
  const ins = db.prepare("INSERT INTO answers (attempt_id, user_id, question_id, question_version, node_id, position, format, difficulty, option_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  questionIds.forEach((id, i) => { const q = questionNow(db, id); ins.run(attemptId, userId, id, q.version, q.topic_id, positions[i] ?? i, q.format, q.difficulty, optionCount(q.format, q)); });
}
/** false = a questão não faz parte desta tentativa. */
export function saveSlot(db: Db, attemptId: number, questionId: number, answer: { format: AnswerFormat; response: any } | null, flagged: boolean, now: Date): boolean {
  return Number(db.prepare('UPDATE answers SET response = ?, flagged = ?, answered_at = ? WHERE attempt_id = ? AND question_id = ? AND recorded_at IS NULL')
    .run(answer === null ? null : encodeResponse(answer.format, answer.response), flagged ? 1 : 0, now.toISOString(), attemptId, questionId).changes) > 0;
}
/** Entrega: a escolha passa a valer. Em branco fica corrigida como errada na nota, mas sem `recorded_at`: não é evidência do que a pessoa sabe. */
export function recordSlot(db: Db, id: number, a: { userId: number; questionId: number; correct: boolean; score?: number; blank: boolean; localDate: string; now: Date }): void {
  // Versão, tópico, dificuldade e nº de alternativas são os do início da prova (gravados na reserva).
  db.prepare('UPDATE answers SET is_correct = ?, score = ?, recorded_at = ?, local_date = ?, previous_at = ? WHERE id = ?')
    .run(a.correct ? 1 : 0, a.score ?? (a.correct ? 1 : 0), a.blank ? null : a.now.toISOString(), a.blank ? null : a.localDate, a.blank ? null : previousAt(db, a.userId, a.questionId), id);
}

/** A pessoa já respondeu esta questão numa atividade que vale? (Prova em andamento não conta.) */
export const hasAnswered = (db: Db, userId: number, questionId: number): boolean =>
  db.prepare("SELECT 1 FROM answers a JOIN attempts t ON t.id = a.attempt_id WHERE a.user_id = ? AND a.question_id = ? AND (t.kind <> 'exam' OR t.finished_at IS NOT NULL) LIMIT 1").get(userId, questionId) !== undefined;
