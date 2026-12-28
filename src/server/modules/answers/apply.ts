/** O que toda resposta que vale provoca, seja qual for a atividade: agenda de revisão, dia de estudo e registro. Um lugar só. */
import type { Db } from '../../db/connection';
import { scheduleAfterAnswer, type ScheduleResult } from '../review/agenda';
import { recordStudy } from '../study/service';
import type { AnswerFormat } from './formats';
import { recordAnswer, type AnswerInput } from './registry';

export function applyAnswer<F extends AnswerFormat>(db: Db, a: AnswerInput<F>): { id: number; schedule: ScheduleResult | null } {
  // Sem correção ainda não há o que agendar: a revisão espaçada depende de acertar ou errar.
  const schedule = a.grade === null ? null : scheduleAfterAnswer(db, { userId: a.userId, questionId: a.questionId, correct: a.grade.correct, confidence: a.confidence ?? null, today: a.localDate, now: a.now });
  recordStudy(db, a.userId, a.localDate);
  return { id: recordAnswer(db, a), schedule };
}
