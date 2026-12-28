import type { AppDeps } from '../../app';
import type { Router } from '../../http/router';
import { requirePermission } from '../auth/middleware';
import { getAnalytics } from './metrics';

/** Indicadores agregados de produto. Só `analytics:read` (admin/superadmin): nunca dados por aluno. */
export function registerAnalyticsRoutes(router: Router, deps: AppDeps): void {
  router.get('/api/admin/analytics', requirePermission(deps, 'analytics:read', () => ({
    body: getAnalytics(deps.db, deps.clock()),
  })));
}
