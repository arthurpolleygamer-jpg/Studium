import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

/** Abre (e cria, se preciso) o banco SQLite com as configurações de integridade corretas. */
export function openDb(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  // WAL: leituras não bloqueiam a escrita. foreign_keys: SQLite desliga por padrão.
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  // Apagar de verdade: zera o conteúdo removido em vez de deixá-lo em páginas livres do arquivo.
  db.exec('PRAGMA secure_delete = ON;');
  return db;
}

/** Executa `fn` dentro de uma transação; faz rollback se lançar erro. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
