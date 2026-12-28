import { z } from 'zod';
import type { AppDeps } from '../../app';
import type { AdminMe, Role } from '../../../shared/api';
import { HttpError, badRequest, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requirePermission } from '../auth/middleware';
import { listAudit } from './audit';
import { permissionsFor, ROLES } from './permissions';
import { changeRole, createStaff, listUsers, resetPassword, setActive } from './users';

const role = z.enum(ROLES as [Role, ...Role[]]);
const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  role,
}).strict();
const roleSchema = z.object({ role }).strict();

function idParam(v: string | undefined): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw badRequest('invalid_id', 'Identificador inválido.');
  return n;
}
const int = (v: string | null, def: number, min: number, max: number): number => {
  if (v === null) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest('invalid_query', 'Parâmetro de consulta inválido.');
  return n;
};

export function registerAdminRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps;

  router.get('/api/admin/me', requirePermission(deps, 'panel:access', (ctx) => {
    const body: AdminMe = { user: ctx.user, permissions: [...permissionsFor(ctx.user.role)] };
    return { body };
  }));

  router.get('/api/admin/users', requirePermission(deps, 'users:read', (ctx) => {
    const r = ctx.url.searchParams.get('role');
    const parsed = r === null ? undefined : role.safeParse(r);
    if (parsed && !parsed.success) throw badRequest('invalid_query', 'Papel inválido.');
    return {
      body: listUsers(db, {
        limit: int(ctx.url.searchParams.get('limit'), 50, 1, 200),
        offset: int(ctx.url.searchParams.get('offset'), 0, 0, 1_000_000),
        role: parsed?.data,
        // Sem filtro, a lista mostra só a equipe; estudantes só aparecem se pedidos (role=student).
        staffOnly: true,
      }),
    };
  }));

  router.post('/api/admin/users', requirePermission(deps, 'users:create', async (ctx) => {
    const input = parse(createSchema, await ctx.readJson());
    return { status: 201, body: await createStaff(db, ctx.user, input) };
  }));

  router.put('/api/admin/users/:id/role', requirePermission(deps, 'users:update_role', async (ctx) => {
    const input = parse(roleSchema, await ctx.readJson());
    return { body: { user: changeRole(db, ctx.user, idParam(ctx.params.id), input.role) } };
  }));

  router.post('/api/admin/users/:id/disable', requirePermission(deps, 'users:disable', (ctx) => ({
    body: { user: setActive(db, ctx.user, idParam(ctx.params.id), false) },
  })));
  router.post('/api/admin/users/:id/enable', requirePermission(deps, 'users:disable', (ctx) => ({
    body: { user: setActive(db, ctx.user, idParam(ctx.params.id), true) },
  })));

  router.post('/api/admin/users/:id/reset-password', requirePermission(deps, 'users:reset_password', async (ctx) => ({
    body: await resetPassword(db, ctx.user, idParam(ctx.params.id)),
  })));

  router.get('/api/admin/audit', requirePermission(deps, 'audit:read', (ctx) => {
    const before = ctx.url.searchParams.get('before');
    const action = ctx.url.searchParams.get('action') ?? undefined;
    if (action !== undefined && action.length > 64) throw new HttpError(400, 'invalid_query', 'Ação inválida.');
    return {
      body: {
        entries: listAudit(db, {
          limit: int(ctx.url.searchParams.get('limit'), 50, 1, 200),
          beforeId: before === null ? undefined : int(before, 0, 1, Number.MAX_SAFE_INTEGER),
          action,
        }),
      },
    };
  }));
}
