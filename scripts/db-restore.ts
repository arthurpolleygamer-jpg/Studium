/**
 * Restaura um backup: npm run db:restore -- --file <caminho> --confirm
 * PARE O SERVIDOR antes. O banco atual é copiado para "<banco>.before-restore-<hora>".
 */
import path from 'node:path';
import { loadConfig } from '../src/server/config';
import { restoreBackup } from '../src/server/modules/cms/backup';

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const file = arg('file');
if (!file || !process.argv.includes('--confirm')) {
  console.error('Uso: npm run db:restore -- --file <backup.db> --confirm   (pare o servidor antes)');
  process.exit(1);
}
const { dbPath } = loadConfig();
if (dbPath === ':memory:') { console.error('STUDIUM_DB aponta para memória.'); process.exit(1); }
const { previous, deletions } = restoreBackup(path.resolve(file), dbPath);
console.log(`[restore] banco restaurado em ${dbPath}.${previous ? ` Cópia anterior: ${previous}` : ''}`);
if (deletions === null) console.warn('[restore] ATENÇÃO: o banco anterior estava ilegível. Contas excluídas depois deste backup podem ter voltado e precisam ser excluídas de novo.');
else if (deletions > 0) console.log(`[restore] ${deletions} conta(s) excluída(s) depois do backup foram excluídas de novo.`);
if (previous) console.log('[restore] A cópia anterior também contém dados pessoais: apague-a quando não precisar mais.');
