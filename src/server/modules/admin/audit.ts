import type { Db } from '../../db/connection';
import type { AuditEntry, Role } from '../../../shared/api';

export interface AuditInput {
  /** null = operação feita por script local (linha de comando). */
  actor: { id: number; role: Role } | null;
  action: string;
  targetType?: string;
  targetId?: number;
  /** Nunca inclua e-mail, nome, senha ou token aqui. */
  detail?: Record<string, unknown>;
}

/** Registra uma ação administrativa. Chame DENTRO da transação da própria ação. */
export function recordAudit(db: Db, a: AuditInput): void {
  db.prepare(
    'INSERT INTO audit_log (actor_id, actor_label, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    a.actor?.id ?? null,
    a.actor ? `user#${a.actor.id}:${a.actor.role}` : 'cli',
    a.action,
    a.targetType ?? null,
    a.targetId ?? null,
    a.detail ? JSON.stringify(a.detail) : null,
  );
}

export function listAudit(db: Db, opts: { limit: number; beforeId?: number | undefined; action?: string | undefined }): AuditEntry[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.beforeId !== undefined) { where.push('id < ?'); args.push(opts.beforeId); }
  if (opts.action !== undefined) { where.push('action = ?'); args.push(opts.action); }
  const rows = db
    .prepare(
      `SELECT id, actor_label, action, target_type, target_id, detail, at FROM audit_log
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`,
    )
    .all(...args, opts.limit) as {
    id: number; actor_label: string; action: string; target_type: string | null; target_id: number | null;
    detail: string | null; at: string;
  }[];
  return rows.map((r) => ({
    id: r.id, actor: r.actor_label, action: r.action, targetType: r.target_type, targetId: r.target_id,
    detail: r.detail ? (JSON.parse(r.detail) as Record<string, unknown>) : null, at: r.at,
  }));
}
