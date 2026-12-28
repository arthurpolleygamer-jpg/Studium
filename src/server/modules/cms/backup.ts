/**
 * Backup consistente do SQLite (`VACUUM INTO`, seguro com o servidor em uso) e restauração.
 * Segurança: o arquivo contém hashes de senha e sessões → vai para pasta própria com modo 0600,
 * NUNCA é servido pela API. Restaurar só pelo script local (com o servidor parado).
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, type Db } from '../../db/connection';
import { migrate } from '../../db/migrate';
import { HttpError, forbidden } from '../../http/errors';
import { listDeletions, reapplyDeletions, type Deletion } from '../account/erase';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import { migrations } from '../../db/migrations';
import type { Actor } from './revisions';

export interface BackupInfo { name: string; size: number; sha256: string; createdAt: string }
const NAME = /^studium-\d{8}-\d{6}-[0-9a-f]{6}\.db$/;

const sha256File = (p: string) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/** Confere que o arquivo é um SQLite íntegro e de uma versão que este código conhece. */
export function verifyBackupFile(file: string): { migrations: number } {
  let chk: DatabaseSync;
  try { chk = new DatabaseSync(file, { readOnly: true }); } catch { throw new HttpError(422, 'invalid_backup', 'Arquivo de backup inválido.'); }
  try {
    const integrity = chk.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (integrity.integrity_check !== 'ok') throw new HttpError(422, 'corrupt_backup', 'Backup corrompido (integrity_check falhou).');
    const applied = (chk.prepare('SELECT id FROM schema_migrations').all() as { id: string }[]).map((r) => r.id);
    const known = new Set(migrations.map((m) => m.id));
    const unknown = applied.filter((id) => !known.has(id));
    if (unknown.length) throw new HttpError(422, 'newer_backup', `Backup de versão mais nova do sistema (${unknown[0]}).`);
    return { migrations: applied.length };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(422, 'invalid_backup', 'Arquivo não parece um banco do STUDIUM.');
  } finally { chk.close(); }
}

export function createBackup(db: Db, dir: string, actor: Actor | null, keep = 14): BackupInfo {
  if (actor && !can(actor.role, 'backup:create')) throw forbidden('Você não tem permissão para criar backups.');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const d = new Date();
  const stamp = d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
  const name = `studium-${stamp}-${randomBytes(3).toString('hex')}.db`;
  const file = path.join(dir, name);
  db.prepare('VACUUM INTO ?').run(file);
  try {
    fs.chmodSync(file, 0o600);
    verifyBackupFile(file);
  } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  const info: BackupInfo = { name, size: fs.statSync(file).size, sha256: sha256File(file), createdAt: d.toISOString() };
  recordAudit(db, { actor, action: 'backup.create', detail: { name, size: info.size } });
  // retenção: mantém os `keep` mais recentes
  const all = listBackups(dir);
  for (const old of all.slice(keep)) fs.rmSync(path.join(dir, old.name), { force: true });
  return info;
}

/**
 * Cópia do banco como estava, feita antes de mudar a estrutura. É o caminho de volta: restaurar este arquivo com a versão anterior do código.
 * Fica fora da rotação automática. Se a cópia falhar, a migração não começa. Contém dados pessoais: apague depois de confirmar que está tudo certo.
 */
export function backupBeforeMigration(db: Db, dir: string, id: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = `antes-de-${id}-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-')}-${randomBytes(3).toString('hex')}.db`; const file = path.join(dir, name);
  db.prepare('VACUUM INTO ?').run(file); fs.chmodSync(file, 0o600);
  try { verifyBackupFile(file); } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  return name;
}

export function listBackups(dir: string): BackupInfo[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => NAME.test(n)).sort().reverse().map((name) => {
    const st = fs.statSync(path.join(dir, name));
    return { name, size: st.size, sha256: sha256File(path.join(dir, name)), createdAt: st.mtime.toISOString() };
  });
}

/**
 * Restaura `backupFile` sobre `dbPath`. Guarda cópia do banco atual. Só uso local (CLI).
 * Contas excluídas depois do backup são excluídas de novo. `deletions: null` = o banco atual estava ilegível
 * e não deu para saber quais eram (quem restaura precisa ser avisado).
 */
export function restoreBackup(backupFile: string, dbPath: string): { previous: string | null; deletions: number | null } {
  verifyBackupFile(backupFile);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  let previous: string | null = null;
  let known: Deletion[] | null = [];
  if (fs.existsSync(dbPath)) {
    // O checkpoint também garante que a cópia de segurança abaixo leve o que ainda estava só no WAL.
    try { const cur = new DatabaseSync(dbPath); try { cur.exec('PRAGMA wal_checkpoint(TRUNCATE)'); known = listDeletions(cur); } finally { cur.close(); } } catch { known = null; }
    previous = `${dbPath}.before-restore-${Date.now()}`;
    fs.copyFileSync(dbPath, previous);
    fs.chmodSync(previous, 0o600);
  }
  const tmp = `${dbPath}.restoring-${process.pid}`;
  fs.copyFileSync(backupFile, tmp);
  fs.chmodSync(tmp, 0o600);
  let deletions: number | null = known ? 0 : null;
  if (known && known.length > 0) {
    const db = openDb(tmp);
    try { migrate(db); deletions = reapplyDeletions(db, known); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } finally { db.close(); }
    fs.rmSync(`${tmp}-wal`, { force: true }); fs.rmSync(`${tmp}-shm`, { force: true });
  }
  fs.renameSync(tmp, dbPath); // troca atômica
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
  return { previous, deletions };
}
