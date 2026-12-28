import { z } from 'zod';
import type { AppDeps } from '../../app';
import { signalsShape, signalsOf } from '../../http/signals';
import { HttpError, notFound, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { dueLessonIds } from '../review/service';
import { localDate } from '../../lib/time';
import { requireAuth } from '../auth/middleware';
import { getActiveGoal } from '../goals/service';
import { getXpSummary } from '../xp/service';
import { answerQuestion, attemptMistakes, finishAttempt, selfGrade, startAttempt } from './attempts';
import { buildTrailResponse } from './progress';

/** Id numérico em rota: qualquer coisa que não seja inteiro positivo é "não encontrado". */
function idParam(raw: string | undefined): number {
  if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) throw notFound();
  return Number(raw);
}

const answerSchema = z.object({
  questionId: z.number().int().positive(),
  position: z.number().int().min(0).max(9).optional(),
  response: z.record(z.string(), z.unknown()).optional(),
  ...signalsShape,
});

export function registerLearningRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps;

  router.get(
    '/api/trail',
    requireAuth(deps, (ctx) => {
      const active = getActiveGoal(db, ctx.userId, ctx.user.timezone, deps.clock());
      if (!active) throw new HttpError(409, 'no_goal', 'Escolha um objetivo primeiro.');
      const body = buildTrailResponse(db, ctx.userId, active.goal);
      const due = dueLessonIds(db, ctx.userId, active.goal.id, localDate(deps.clock(), ctx.user.timezone));
      for (const s of body.subjects) for (const t of s.topics) t.fading = t.status === 'mastered' && t.lessons.some((l) => due.has(l.id));
      return { body };
    }),
  );

  router.get(
    '/api/me/xp',
    requireAuth(deps, (ctx) => ({ body: { xp: getXpSummary(db, ctx.userId) } })),
  );

  router.post(
    '/api/lessons/:lessonId/attempts',
    requireAuth(deps, (ctx) => ({
      status: 200,
      body: startAttempt(db, ctx.user, idParam(ctx.params.lessonId), deps.clock()),
    })),
  );

  router.post(
    '/api/attempts/:attemptId/answers',
    requireAuth(deps, async (ctx) => {
      const attemptId = idParam(ctx.params.attemptId);
      const input = parse(answerSchema, await ctx.readJson());
      return { body: answerQuestion(db, ctx.user, attemptId, input.questionId, input, deps.clock(), signalsOf(input)) };
    }),
  );

  router.post(
    '/api/attempts/:attemptId/self-grade',
    requireAuth(deps, async (ctx) => {
      const b = parse(z.object({ questionId: z.number().int().positive(), correct: z.boolean() }).strict(), await ctx.readJson());
      return { body: selfGrade(db, ctx.user, idParam(ctx.params.attemptId), b.questionId, b.correct, deps.clock()) };
    }),
  );

  router.post(
    '/api/attempts/:attemptId/finish',
    requireAuth(deps, (ctx) => ({ body: finishAttempt(db, ctx.user, idParam(ctx.params.attemptId), deps.clock()) })),
  );

  router.get(
    '/api/attempts/:attemptId/mistakes',
    requireAuth(deps, (ctx) => ({ body: { items: attemptMistakes(db, ctx.userId, idParam(ctx.params.attemptId)) } })),
  );
}
