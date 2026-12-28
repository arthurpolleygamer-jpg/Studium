import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../../db/connection';
import type { AuthUser } from '../../../shared/api';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

/** Cria sessão e devolve o token em claro (só existe aqui; no banco fica o hash). */
export function createSession(db: Db, userId: number, days: number, now = new Date()): CreatedSession {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  db.prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(
    userId,
    sha256(token),
    expiresAt.toISOString(),
  );
  return { token, expiresAt };
}

/** Resolve o usuário dono do token, ou null se inexistente/expirado. */
export function resolveSession(db: Db, token: string, now = new Date()): AuthUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.timezone, u.role, u.active, u.must_change_password, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .get(sha256(token)) as
    | (Omit<AuthUser, 'mustChangePassword'> & { expires_at: string; active: number; must_change_password: number })
    | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= now.getTime()) {
    deleteSession(db, token);
    return null;
  }
  // Conta desativada: a sessão deixa de valer na hora, sem esperar expirar.
  if (row.active !== 1) return null;
  return {
    id: row.id, email: row.email, name: row.name, timezone: row.timezone,
    role: row.role, mustChangePassword: row.must_change_password === 1,
  };
}

/** Encerra todas as sessões do usuário (opcionalmente poupando a sessão atual). */
export function revokeUserSessions(db: Db, userId: number, exceptToken?: string): number {
  const r = exceptToken
    ? db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, sha256(exceptToken))
    : db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(r.changes);
}

export function deleteSession(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/** Remove sessões vencidas. Chamado de tempos em tempos pelo servidor. */
export function purgeExpiredSessions(db: Db, now = new Date()): number {
  const r = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
  return Number(r.changes);
}
