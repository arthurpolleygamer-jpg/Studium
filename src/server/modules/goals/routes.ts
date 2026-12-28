import { z } from 'zod';
import type { AppDeps } from '../../app';
import type { DailyMinutes } from '../../../shared/api';
import { HttpError, badRequest, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { addDays, isValidIsoDate, localDate } from '../../lib/time';
import { requireAuth } from '../auth/middleware';
import { enroll, findGoalBySlug, getActiveGoal, listGoals } from './service';

const enrollSchema = z.object({
  goalSlug: z.string().min(1).max(60),
  dailyMinutes: z.union([z.literal(5), z.literal(10), z.literal(20)], {
    error: 'Escolha 5, 10 ou 20 minutos por dia.',
  }),
  examDate: z
    .string()
    .refine(isValidIsoDate, 'Data inválida. Use o formato AAAA-MM-DD.')
    .nullable()
    .optional(),
});

export function registerGoalRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps;

  // Lista pública: a tela de escolha pode ser montada antes de qualquer decisão.
  router.get('/api/goals', () => ({ body: { goals: listGoals(db) } }));

  router.get(
    '/api/me/goal',
    requireAuth(deps, (ctx) => ({ body: { goal: getActiveGoal(db, ctx.userId, ctx.user.timezone, deps.clock()) } })),
  );

  router.put(
    '/api/me/goal',
    requireAuth(deps, async (ctx) => {
      const input = parse(enrollSchema, await ctx.readJson());
      const goal = findGoalBySlug(db, input.goalSlug);
      if (!goal) throw new HttpError(404, 'goal_not_found', 'Objetivo não encontrado.');
      if (!goal.available) {
        throw new HttpError(409, 'goal_unavailable', `${goal.name} ainda não está disponível.`);
      }

      const examDate = input.examDate ?? null;
      if (examDate) {
        const today = localDate(deps.clock(), ctx.user.timezone);
        if (examDate < today) throw badRequest('exam_date_past', 'A data da prova já passou.');
        if (examDate > addDays(today, 3 * 365)) {
          throw badRequest('exam_date_too_far', 'A data da prova está distante demais.');
        }
      }

      enroll(db, ctx.userId, goal.id, input.dailyMinutes as DailyMinutes, examDate);
      return { body: { goal: getActiveGoal(db, ctx.userId, ctx.user.timezone, deps.clock()) } };
    }),
  );
}
