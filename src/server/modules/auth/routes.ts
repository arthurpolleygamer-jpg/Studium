import { clientIp } from '../../http/client-ip';
import { z } from 'zod';
import type { AppDeps } from '../../app';
import type { AuthResponse, AuthUser } from '../../../shared/api';
import { HttpError, conflict, parse, unauthorized } from '../../http/errors';
import { serializeCookie } from '../../http/cookies';
import { RateLimiter } from '../../http/rate-limit';
import type { Router } from '../../http/router';
import { SESSION_COOKIE, requireAuth, sessionToken } from './middleware';
import { dummyHash, hashPassword, verifyPassword } from './password';
import { setOwnPassword } from '../admin/users';
import { createSession, deleteSession } from './sessions';

const timezone = z.string().refine(
  (v) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: v });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Fuso horário inválido.' },
);

const email = z.string().trim().toLowerCase().email('E-mail inválido.').max(254);

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Informe seu nome.').max(80),
  email,
  password: z.string().min(8, 'A senha precisa ter ao menos 8 caracteres.').max(128),
  timezone: timezone.optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'A senha precisa ter ao menos 8 caracteres.').max(128),
});

const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Informe a senha.').max(128),
});

interface UserRow extends Omit<AuthUser, 'mustChangePassword'> {
  password_hash: string;
  active: number;
  must_change_password: number;
}

export interface AuthRouteOptions {
  loginMaxAttempts?: number;
  loginWindowMs?: number;
}

export function registerAuthRoutes(router: Router, deps: AppDeps, opts: AuthRouteOptions = {}): void {
  const { db, config } = deps;
  // 10 tentativas de login por IP+e-mail a cada 15 min; 20 cadastros por IP por hora.
  const loginLimiter = new RateLimiter(opts.loginMaxAttempts ?? 10, opts.loginWindowMs ?? 15 * 60_000);
  const registerLimiter = new RateLimiter(20, 60 * 60_000);

  const sessionCookie = (token: string, expiresAt: Date) =>
    serializeCookie(SESSION_COOKIE, token, {
      maxAgeSeconds: (expiresAt.getTime() - Date.now()) / 1000,
      secure: config.secureCookies,
    });

  router.post('/api/auth/register', async (ctx) => {
    const ip = clientIp(ctx.req, config.clientIpHeader);
    if (!registerLimiter.hit(ip)) {
      throw new HttpError(429, 'too_many_requests', 'Muitos cadastros. Tente novamente mais tarde.');
    }
    const input = parse(registerSchema, await ctx.readJson());
    const passwordHash = await hashPassword(input.password);

    let userId: number;
    try {
      const r = db
        .prepare('INSERT INTO users (email, name, password_hash, timezone) VALUES (?, ?, ?, ?)')
        .run(input.email, input.name, passwordHash, input.timezone ?? 'America/Sao_Paulo');
      userId = Number(r.lastInsertRowid);
    } catch (err) {
      if (err instanceof Error && /UNIQUE constraint failed: users\.email/.test(err.message)) {
        throw conflict('email_taken', 'Este e-mail já está cadastrado.');
      }
      throw err;
    }

    const session = createSession(db, userId, config.sessionDays);
    const user: AuthUser = {
      id: userId,
      email: input.email,
      name: input.name,
      timezone: input.timezone ?? 'America/Sao_Paulo',
      // Cadastro público SEMPRE cria estudante; o papel nunca vem do corpo da requisição.
      role: 'student',
      mustChangePassword: false,
    };
    const body: AuthResponse = { user };
    return {
      status: 201,
      body,
      headers: { 'Set-Cookie': sessionCookie(session.token, session.expiresAt) },
    };
  });

  router.post('/api/auth/login', async (ctx) => {
    const input = parse(loginSchema, await ctx.readJson());
    const key = `${clientIp(ctx.req, config.clientIpHeader)}|${input.email}`;
    if (!loginLimiter.hit(key)) {
      throw new HttpError(429, 'too_many_attempts', 'Muitas tentativas. Aguarde alguns minutos.');
    }

    const row = db
      .prepare(
        'SELECT id, email, name, timezone, role, active, must_change_password, password_hash FROM users WHERE email = ?',
      )
      .get(input.email) as UserRow | undefined;

    // Sempre executa um scrypt, exista ou não a conta, para igualar o tempo de resposta.
    const ok = await verifyPassword(input.password, row?.password_hash ?? (await dummyHash()));
    if (!row || !ok) throw unauthorized('E-mail ou senha incorretos.');
    // Só revela que a conta está desativada a quem acertou a senha (não vaza existência de conta).
    if (row.active !== 1) throw new HttpError(403, 'account_disabled', 'Esta conta está desativada.');

    loginLimiter.reset(key);
    const session = createSession(db, row.id, config.sessionDays);
    const body: AuthResponse = {
      user: {
        id: row.id, email: row.email, name: row.name, timezone: row.timezone,
        role: row.role, mustChangePassword: row.must_change_password === 1,
      },
    };
    return { body, headers: { 'Set-Cookie': sessionCookie(session.token, session.expiresAt) } };
  });

  router.post('/api/auth/logout', (ctx) => {
    const token = sessionToken(ctx);
    if (token) deleteSession(db, token);
    return {
      status: 204,
      headers: {
        'Set-Cookie': serializeCookie(SESSION_COOKIE, '', { maxAgeSeconds: 0, secure: config.secureCookies }),
      },
    };
  });

  router.get(
    '/api/auth/me',
    requireAuth(deps, (ctx) => {
      const body: AuthResponse = { user: ctx.user };
      return { body };
    }, { allowPendingPasswordChange: true }),
  );

  const changeLimiter = new RateLimiter(opts.loginMaxAttempts ?? 5, opts.loginWindowMs ?? 15 * 60_000);
  router.post(
    '/api/auth/change-password',
    requireAuth(deps, async (ctx) => {
      if (!changeLimiter.hit(String(ctx.user.id))) {
        throw new HttpError(429, 'too_many_attempts', 'Muitas tentativas. Aguarde alguns minutos.');
      }
      const input = parse(changePasswordSchema, await ctx.readJson());
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(ctx.user.id) as { password_hash: string };
      if (!(await verifyPassword(input.currentPassword, row.password_hash))) {
        throw new HttpError(400, 'wrong_password', 'Senha atual incorreta.');
      }
      if (input.newPassword === input.currentPassword) {
        throw new HttpError(400, 'same_password', 'A nova senha deve ser diferente da atual.');
      }
      setOwnPassword(db, ctx.user.id, await hashPassword(input.newPassword), sessionToken(ctx) as string);
      changeLimiter.reset(String(ctx.user.id));
      return { status: 204 };
    }, { allowPendingPasswordChange: true }),
  );
}
