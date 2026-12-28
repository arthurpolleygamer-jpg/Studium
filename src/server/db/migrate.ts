import { transaction, type Db } from './connection';
import { migrations, type Migration } from './migrations';

export interface MigrationResult {
  applied: string[];
}

/**
 * Aplica, em ordem, as migrações ainda não registradas. Cada migração roda em uma
 * transação própria e é registrada junto, então uma falha nunca deixa o banco pela metade.
 */
export function migrate(db: Db, list: Migration[] = migrations): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const done = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as { id: string }[]).map((r) => r.id),
  );

  const ids = list.map((m) => m.id);
  if (new Set(ids).size !== ids.length) throw new Error('IDs de migração duplicados');
  if ([...ids].sort().join() !== ids.join()) throw new Error('Migrações fora de ordem');

  const applied: string[] = [];
  for (const m of list) {
    if (done.has(m.id)) continue;
    if (m.rebuild) db.exec('PRAGMA foreign_keys = OFF;'); // não tem efeito dentro de transação
    try {
      transaction(db, () => {
        db.exec(m.sql);
        const problems = m.verify?.(db) ?? [];
        if (m.rebuild) for (const r of db.prepare('PRAGMA foreign_key_check').all() as { table: string; parent: string }[]) problems.push(`${r.table} aponta para ${r.parent} inexistente`);
        if (problems.length) throw new Error(`Migração ${m.id} desfeita, o banco não foi alterado:\n- ${problems.slice(0, 20).join('\n- ')}`);
        db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(m.id);
      });
    } finally {
      if (m.rebuild) db.exec('PRAGMA foreign_keys = ON;');
    }
    applied.push(m.id);
  }
  return { applied };
}

/** Migrações que ainda faltam num banco que já tem dados (vazio = banco novo ou em dia). */
export function pendingOnExisting(db: Db, list: Migration[] = migrations): string[] {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get()) return [];
  const done = new Set((db.prepare('SELECT id FROM schema_migrations').all() as { id: string }[]).map((r) => r.id));
  return done.size === 0 ? [] : list.filter((m) => !done.has(m.id)).map((m) => m.id);
}
