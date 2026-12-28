import { z } from 'zod';
import type { AppDeps } from '../../app';
import type { TodayResponse } from '../../../shared/api';
import { signalsShape, signalsOf } from '../../http/signals';
import { HttpError, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { isValidTimezone, localDate } from '../../lib/time';
import { requireAuth } from '../auth/middleware';
import { getActiveGoal } from '../goals/service';
import { buildTrail, openAttemptLessonIds } from '../learning/progress';
import { pickNext } from '../learning/trail';
import { loadStudyDays } from '../study/service';
import { openExam } from '../exams/service';
import { computeStreak, weekOf } from '../study/streak';
import { getXpSummary } from '../xp/service';
import { answerReview, countDue, getQueue } from './service';

const answerSchema = z.object({
  questionId: z.number().int().positive(),
  position: z.number().int().min(0).max(9).optional(), response: z.record(z.string(), z.unknown()).optional(),
  ...signalsShape,
});

const timezoneSchema = z.object({
  timezone: z.string().max(64).refine(isValidTimezone, 'Fuso horário inválido.'),
});

const noGoal = () => new HttpError(409, 'no_goal', 'Escolha um objetivo primeiro.');

export function registerReviewRoutes(router: Router, deps: AppDeps): void {
  const { db, clock } = deps;

  router.get(
    '/api/today',
    requireAuth(deps, (ctx): { body: TodayResponse } => {
      const now = clock();
      const active = getActiveGoal(db, ctx.userId, ctx.user.timezone, now);
      if (!active) throw noGoal();
      const exam = openExam(db, ctx.user, now); // antes de tudo: encerra prova vencida, que mexe em sequência, meta e revisões
      const today = localDate(now, ctx.user.timezone);
      const days = loadStudyDays(db, ctx.userId);
      const streak = computeStreak(days.map((d) => d.day), today);
      const done = days.find((d) => d.day === today)?.answers ?? 0;
      const trail = buildTrail(db, ctx.userId, active.goal.id);
      return {
        body: {
          date: today,
          timezone: ctx.user.timezone,
          goal: { name: active.goal.name, daysUntilExam: active.daysUntilExam },
          streak,
          week: weekOf(days.map((d) => d.day), today, streak.frozen),
          daily: { target: active.dailyQuestionTarget, done, reached: done >= active.dailyQuestionTarget },
          openExam: exam,
          reviewsDue: countDue(db, ctx.userId, active.goal.id, today),
          next: pickNext(trail, openAttemptLessonIds(db, ctx.userId)),
          xp: getXpSummary(db, ctx.userId),
        },
      };
    }),
  );

  router.get(
    '/api/review',
    requireAuth(deps, (ctx) => {
      const now = clock();
      const active = getActiveGoal(db, ctx.userId, ctx.user.timezone, now);
      if (!active) throw noGoal();
      return { body: getQueue(db, ctx.userId, active.goal.id, ctx.user.timezone, now) };
    }),
  );

  router.post(
    '/api/review/answers',
    requireAuth(deps, async (ctx) => {
      const input = parse(answerSchema, await ctx.readJson());
      const now = clock();
      const active = getActiveGoal(db, ctx.userId, ctx.user.timezone, now);
      if (!active) throw noGoal();
      return { body: answerReview(db, ctx.user, active.goal.id, input.questionId, input, now, signalsOf(input)) };
    }),
  );

  // O "dia" do aluno (sequência, meta, vencimento das revisões) depende do fuso: precisa ser editável.
  router.put(
    '/api/me/timezone',
    requireAuth(deps, async (ctx) => {
      const { timezone } = parse(timezoneSchema, await ctx.readJson());
      db.prepare('UPDATE users SET timezone = ? WHERE id = ?').run(timezone, ctx.userId);
      return { body: { timezone } };
    }),
  );
}
