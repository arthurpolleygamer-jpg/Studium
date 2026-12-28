import type { AppDeps } from '../../app';
import { HttpError } from '../../http/errors';
import type { Router } from '../../http/router';
import { requireAuth } from '../auth/middleware';
import { getActiveGoal } from '../goals/service';
import { getCatalog } from './catalog';

export function registerContentRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps;

  // Catálogo do objetivo ativo do usuário (sem progresso; o progresso vem com as trilhas).
  router.get(
    '/api/catalog',
    requireAuth(deps, (ctx) => {
      const active = getActiveGoal(db, ctx.userId, ctx.user.timezone);
      if (!active) throw new HttpError(409, 'no_goal', 'Escolha um objetivo primeiro.');
      return { body: { goal: active.goal, subjects: getCatalog(db, active.goal.id) } };
    }),
  );
}
