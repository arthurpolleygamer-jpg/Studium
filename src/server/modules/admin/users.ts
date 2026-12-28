import { randomInt } from 'node:crypto';
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import type { AdminUserList, AdminUserSummary, Role } from '../../../shared/api';
import { hashPassword } from '../auth/password';
import { revokeUserSessions } from '../auth/sessions';
import { recordAudit } from './audit';
import { assignableRoles, canChangeRole, canManageUser, STAFF_ROLES } from './permissions';

export interface Actor { id: number; role: Role }

interface Row {
  id: number; name: string; email: string; role: Role; active: number; must_change_password: number; created_at: string;
}
const COLS = 'id, name, email, role, active, must_change_password, created_at';
const toSummary = (r: Row): AdminUserSummary => ({
  id: r.id, name: r.name, email: r.email, role: r.role, active: r.active === 1,
  mustChangePassword: r.must_change_password === 1, createdAt: r.created_at,
});

/** Senha temporária aleatória (~96 bits), legível e sem caracteres ambíguos. */
export function generateTemporaryPassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 16; i++) out += alphabet[randomInt(alphabet.length)]; // sem viés de módulo
  return out.replace(/(.{4})(?=.)/g, '$1-');
}

function load(db: Db, id: number): Row {
  const r = db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id) as Row | undefined;
  if (!r) throw notFound('Usuário não encontrado.');
  return { ...r };
}

function activeSuperadmins(db: Db): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'superadmin' AND active = 1").get() as { n: number }).n;
}

export function listUsers(
  db: Db,
  opts: { limit: number; offset: number; role?: Role | undefined; staffOnly: boolean },
): AdminUserList {
  // Somente dados de conta. Nada de progresso, respostas ou métricas individuais.
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.role) { where.push('role = ?'); args.push(opts.role); }
  else if (opts.staffOnly) where.push("role <> 'student'");
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM users ${w}`).get(...args) as { n: number }).n;
  const rows = db.prepare(`SELECT ${COLS} FROM users ${w} ORDER BY id LIMIT ? OFFSET ?`).all(...args, opts.limit, opts.offset) as unknown as Row[];
  return { total, users: rows.map(toSummary) };
}

export async function createStaff(
  db: Db, actor: Actor, input: { name: string; email: string; role: Role },
): Promise<{ user: AdminUserSummary; temporaryPassword: string }> {
  if (input.role === 'student' || !STAFF_ROLES.includes(input.role)) {
    throw new HttpError(400, 'invalid_role', 'Informe um papel de equipe.');
  }
  if (!assignableRoles(actor.role).includes(input.role)) throw forbidden('Você não pode conceder este papel.');
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  return transaction(db, () => {
    let id: number;
    try {
      id = Number(
        db.prepare('INSERT INTO users (email, name, password_hash, role, must_change_password) VALUES (?, ?, ?, ?, 1)')
          .run(input.email, input.name, hash, input.role).lastInsertRowid,
      );
    } catch (err) {
      if (err instanceof Error && /UNIQUE constraint failed: users\.email/.test(err.message)) {
        throw conflict('email_taken', 'Este e-mail já está cadastrado.');
      }
      throw err;
    }
    recordAudit(db, { actor, action: 'user.create', targetType: 'user', targetId: id, detail: { role: input.role } });
    return { user: toSummary(load(db, id)), temporaryPassword };
  });
}

export function changeRole(db: Db, actor: Actor, targetId: number, newRole: Role): AdminUserSummary {
  return transaction(db, () => {
    const t = load(db, targetId);
    if (t.id === actor.id) throw forbidden('Você não pode alterar o seu próprio papel.');
    if (!canChangeRole(actor.role, t.role, newRole)) throw forbidden('Você não pode atribuir este papel.');
    if (t.role === newRole) return toSummary(t);
    if (t.role === 'superadmin' && t.active === 1 && activeSuperadmins(db) <= 1) {
      throw conflict('last_superadmin', 'Não é possível rebaixar o último superadministrador.');
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(newRole, t.id);
    revokeUserSessions(db, t.id);
    recordAudit(db, { actor, action: 'user.role_change', targetType: 'user', targetId: t.id, detail: { from: t.role, to: newRole } });
    return toSummary(load(db, t.id));
  });
}

export function setActive(db: Db, actor: Actor, targetId: number, active: boolean): AdminUserSummary {
  return transaction(db, () => {
    const t = load(db, targetId);
    if (t.id === actor.id) throw forbidden('Você não pode desativar a sua própria conta.');
    if (!canManageUser(actor.role, t.role)) throw forbidden('Você não pode gerenciar esta conta.');
    if (!active && t.role === 'superadmin' && t.active === 1 && activeSuperadmins(db) <= 1) {
      throw conflict('last_superadmin', 'Não é possível desativar o último superadministrador.');
    }
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, t.id);
    if (!active) revokeUserSessions(db, t.id);
    recordAudit(db, { actor, action: active ? 'user.enable' : 'user.disable', targetType: 'user', targetId: t.id });
    return toSummary(load(db, t.id));
  });
}

export async function resetPassword(
  db: Db, actor: Actor, targetId: number,
): Promise<{ user: AdminUserSummary; temporaryPassword: string }> {
  const t = load(db, targetId);
  if (t.id === actor.id) throw forbidden('Use a troca de senha para a sua própria conta.');
  if (!canManageUser(actor.role, t.role)) throw forbidden('Você não pode gerenciar esta conta.');
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  return transaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(hash, t.id);
    revokeUserSessions(db, t.id);
    recordAudit(db, { actor, action: 'user.reset_password', targetType: 'user', targetId: t.id });
    return { user: toSummary(load(db, t.id)), temporaryPassword };
  });
}

/** Troca de senha pelo próprio usuário. Encerra as outras sessões e limpa a exigência de troca. */
export function setOwnPassword(db: Db, userId: number, newHash: string, keepToken: string): void {
  transaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(newHash, userId);
    revokeUserSessions(db, userId, keepToken);
  });
}

/** Cria (ou promove) um superadministrador. Só é chamada pelo script local, nunca pela API. */
export async function createSuperadmin(
  db: Db, input: { email: string; name: string; password: string },
): Promise<{ id: number }> {
  const hash = await hashPassword(input.password);
  return transaction(db, () => {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(input.email) as { id: number } | undefined;
    let id: number;
    if (existing) {
      id = existing.id;
      db.prepare("UPDATE users SET role = 'superadmin', active = 1, password_hash = ?, must_change_password = 1 WHERE id = ?").run(hash, id);
      revokeUserSessions(db, id);
    } else {
      id = Number(
        db.prepare("INSERT INTO users (email, name, password_hash, role, must_change_password) VALUES (?, ?, ?, 'superadmin', 1)")
          .run(input.email, input.name, hash).lastInsertRowid,
      );
    }
    recordAudit(db, { actor: null, action: existing ? 'user.superadmin_promote' : 'user.superadmin_create', targetType: 'user', targetId: id });
    return { id };
  });
}
