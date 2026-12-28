import type { AppDeps } from '../../app';
import type { ActivityResponse } from '../../../shared/api';
import { badRequest } from '../../http/errors';
import type { Router } from '../../http/router';
import { addDays, localDate } from '../../lib/time';
import { requireAuth } from '../auth/middleware';
import { loadStudyDays } from './service';

export function registerStudyRoutes(router: Router, deps: AppDeps): void {
  const { db, clock } = deps;
  /** Questões respondidas por dia nos últimos 7 ou 30 dias (dia do aluno, no fuso dele), sempre com os dias sem estudo como 0. */
  router.get('/api/me/activity', requireAuth(deps, (ctx): { body: ActivityResponse } => {
    const raw = ctx.url.searchParams.get('days') ?? '7';
    if (raw !== '7' && raw !== '30') throw badRequest('invalid_range', 'Use days=7 ou days=30.');
    const n = Number(raw);
    const today = localDate(clock(), ctx.user.timezone);
    const all = loadStudyDays(db, ctx.userId);
    const byDay = new Map(all.map((d) => [d.day, d.answers]));
    const days = Array.from({ length: n }, (_, i) => { const date = addDays(today, i - (n - 1)); return { date, answers: byDay.get(date) ?? 0 }; });
    return { body: { date: today, days, totals: { answers: all.reduce((s, d) => s + d.answers, 0), studyDays: all.length } } };
  }));
}
