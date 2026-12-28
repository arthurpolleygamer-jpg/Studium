import type { AppDeps } from '../../app';
import type { AuthUser } from '../../../shared/api';
import { HttpError, unauthorized } from '../../http/errors';
import { parseCookies } from '../../http/cookies';
import type { Handler, Reply, RequestContext } from '../../http/router';
import { can, type Permission } from '../admin/permissions';
import { resolveSession } from './sessions';

export const SESSION_COOKIE = 'studium_session';

export interface AuthedContext extends RequestContext {
  user: AuthUser;
  userId: number;
}

export function sessionToken(ctx: Pick<RequestContext, 'req'>): string | undefined {
  return parseCookies(ctx.req.headers.cookie)[SESSION_COOKIE];
}

export interface AuthOptions {
  /** Permite a rota mesmo com troca de senha pendente (só /me e troca de senha). */
  allowPendingPasswordChange?: boolean;
}

/** Envolve um handler: só executa se houver sessão válida; senão responde 401. */
export function requireAuth(
  deps: Pick<AppDeps, 'db'>,
  handler: (ctx: AuthedContext) => Reply | Promise<Reply>,
  opts: AuthOptions = {},
): Handler {
  return (ctx) => {
    const token = sessionToken(ctx);
    const user = token ? resolveSession(deps.db, token) : null;
    if (!user) throw unauthorized();
    // Conta de equipe com senha temporária só pode trocar a senha.
    if (user.mustChangePassword && !opts.allowPendingPasswordChange) {
      throw new HttpError(403, 'password_change_required', 'Troque a senha temporária para continuar.');
    }
    ctx.userId = user.id;
    return handler(Object.assign(ctx, { user, userId: user.id }));
  };
}

/**
 * Como requireAuth, mas exige também a permissão. 401 sem sessão; 403 se o papel não a tem
 * (estudantes recebem 403 em toda a área administrativa).
 */
export function requirePermission(
  deps: Pick<AppDeps, 'db'>,
  permission: Permission,
  handler: (ctx: AuthedContext) => Reply | Promise<Reply>,
): Handler {
  return requireAuth(deps, (ctx) => {
    if (!can(ctx.user.role, permission)) throw new HttpError(403, 'forbidden', 'Você não tem permissão para esta ação.');
    return handler(ctx);
  });
}
