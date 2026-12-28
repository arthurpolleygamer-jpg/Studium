import { transaction, type Db } from '../../db/connection';

/**
 * Apaga uma pessoa. As tabelas com FK para `users` caem por CASCADE (o teste de conta varre o esquema e falha
 * se uma tabela nova ficar de fora). Assinaturas ficam SEM vínculo com a pessoa (user_id nulo): registro financeiro.
 * `account_deletions` não identifica ninguém; serve para reaplicar a exclusão se um backup antigo for restaurado.
 */
export function eraseUser(db: Db, userId: number, at: string): boolean {
  return transaction(db, () => {
    const u = db.prepare('SELECT created_at c FROM users WHERE id = ?').get(userId) as { c: string } | undefined;
    if (!u) return false;
    db.prepare("UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND status = 'pending'").run(at, userId);
    db.prepare('INSERT OR IGNORE INTO account_deletions (user_id, user_created_at, deleted_at) VALUES (?, ?, ?)').run(userId, u.c, at);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return true;
  });
}

export interface Deletion { user_id: number; user_created_at: string; deleted_at: string }
export const listDeletions = (db: Db): Deletion[] =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'account_deletions'").get()
    ? (db.prepare('SELECT user_id, user_created_at, deleted_at FROM account_deletions').all() as unknown as Deletion[]) : [];

/** Reaplica exclusões num banco restaurado. Casa id + data de criação: um id reaproveitado depois da restauração não é atingido. */
export function reapplyDeletions(db: Db, list: Deletion[]): number {
  let erased = 0;
  for (const d of list) {
    if (db.prepare('SELECT 1 FROM users WHERE id = ? AND created_at = ?').get(d.user_id, d.user_created_at) && eraseUser(db, d.user_id, d.deleted_at)) erased++;
    else db.prepare('INSERT OR IGNORE INTO account_deletions (user_id, user_created_at, deleted_at) VALUES (?, ?, ?)').run(d.user_id, d.user_created_at, d.deleted_at);
  }
  return erased;
}
