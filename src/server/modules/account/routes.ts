import { z } from 'zod';
import type { AppDeps } from '../../app';
import { serializeCookie } from '../../http/cookies';
import { HttpError, conflict, parse } from '../../http/errors';
import { RateLimiter } from '../../http/rate-limit';
import type { Router } from '../../http/router';
import { SESSION_COOKIE, requireAuth } from '../auth/middleware';
import { verifyPassword } from '../auth/password';
import type { PaymentProvider } from '../billing/provider';
import { eraseUser } from './erase';
import { exportUserData } from './export';

const profileBody = z.object({ name: z.string().trim().min(1, 'Informe seu nome.').max(80, 'Use até 80 caracteres.') }).strict();
const deleteBody = z.object({ password: z.string().min(1, 'Informe a senha.').max(128) }).strict();

export function registerAccountRoutes(router: Router, deps: AppDeps, provider: PaymentProvider | null): void {
  const { db, clock, config } = deps;
  const exportLimiter = new RateLimiter(10, 60 * 60_000);
  const deleteLimiter = new RateLimiter(5, 15 * 60_000);

  router.put('/api/me/profile', requireAuth(deps, async (ctx) => {
    const { name } = parse(profileBody, await ctx.readJson());
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, ctx.userId);
    return { body: { name } };
  }));

  router.get('/api/me/export', requireAuth(deps, (ctx) => {
    if (!exportLimiter.hit(String(ctx.userId))) throw new HttpError(429, 'too_many_requests', 'Muitos pedidos. Tente de novo mais tarde.');
    const now = clock().toISOString();
    return { body: exportUserData(db, ctx.userId, now), headers: { 'Content-Disposition': `attachment; filename="studium-meus-dados-${now.slice(0, 10)}.json"` } };
  }));

  router.post('/api/me/delete-account', requireAuth(deps, async (ctx) => {
    // Equipe não se autoexclui: autoria e auditoria precisam continuar rastreáveis; um administrador desativa a conta.
    if (ctx.user.role !== 'student') throw new HttpError(403, 'staff_account', 'Contas da equipe só podem ser encerradas por um administrador.');
    if (!deleteLimiter.hit(String(ctx.userId))) throw new HttpError(429, 'too_many_attempts', 'Muitas tentativas. Aguarde alguns minutos.');
    const { password } = parse(deleteBody, await ctx.readJson());
    const row = db.prepare('SELECT password_hash h FROM users WHERE id = ?').get(ctx.userId) as { h: string };
    if (!(await verifyPassword(password, row.h))) throw new HttpError(400, 'wrong_password', 'Senha incorreta.');

    // Primeiro parar a cobrança; se não der, NÃO excluir (senão a pessoa seguiria sendo cobrada sem ter conta).
    const sub = db.prepare("SELECT id, provider, provider_sub_ref ref FROM subscriptions WHERE user_id = ? AND status IN ('active', 'past_due') AND cancel_at_period_end = 0").get(ctx.userId) as { id: number; provider: string; ref: string } | undefined;
    if (sub) {
      if (provider?.name !== sub.provider) throw conflict('subscription_not_cancelable', 'Não conseguimos cancelar sua assinatura agora, então a conta não foi excluída. Fale com o suporte.');
      try { await provider.cancelSubscription(sub.ref); } catch { throw new HttpError(502, 'payment_provider_error', 'Não conseguimos cancelar sua assinatura agora, então a conta não foi excluída. Tente de novo em instantes.'); }
      db.prepare('UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?').run(clock().toISOString(), sub.id);
    }
    eraseUser(db, ctx.userId, clock().toISOString());
    return { status: 204, headers: { 'Set-Cookie': serializeCookie(SESSION_COOKIE, '', { maxAgeSeconds: 0, secure: config.secureCookies }) } };
  }));
}
