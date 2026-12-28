import type { AppDeps } from '../../app';
import { HttpError } from '../../http/errors';
import type { Router } from '../../http/router';
import { localDate } from '../../lib/time';
import { requireAuth } from '../auth/middleware';
import { getActiveGoal } from '../goals/service';
import { getMastery } from './service';

export function registerPedagogyRoutes(router: Router, deps: AppDeps): void {
  const { db, clock } = deps;

  router.get(
    '/api/mastery',
    requireAuth(deps, (ctx) => {
      const now = clock();
      const active = getActiveGoal(db, ctx.userId, ctx.user.timezone, now);
      if (!active) throw new HttpError(409, 'no_goal', 'Escolha um objetivo primeiro.');
      return { body: getMastery(db, ctx.userId, active.goal.id, localDate(now, ctx.user.timezone)) };
    }),
  );
}
