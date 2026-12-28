/** Backup manual: npm run db:backup  (usa STUDIUM_DB e STUDIUM_BACKUP_DIR). Seguro com o servidor ligado. */
import { loadConfig } from '../src/server/config';
import { openDb } from '../src/server/db/connection';
import { createBackup } from '../src/server/modules/cms/backup';

const config = loadConfig();
const db = openDb(config.dbPath);
const info = createBackup(db, config.backupDir, null, config.backupKeep);
db.close();
console.log(`[backup] ${config.backupDir}/${info.name}  (${info.size} bytes, sha256 ${info.sha256})`);
