import { loadConfig } from '../src/server/config';
import { openDb } from '../src/server/db/connection';
import { migrate, pendingOnExisting } from '../src/server/db/migrate';
import { backupBeforeMigration } from '../src/server/modules/cms/backup';
import { enemCurriculum } from '../src/server/modules/content/curriculum';
import { organizeContent } from '../src/server/modules/content/organize';
import { goals } from '../src/server/modules/content/enem';
import { seedContent } from '../src/server/modules/content/seed';

const config = loadConfig();
const db = openDb(config.dbPath);
const pending = pendingOnExisting(db);
if (pending.length) console.log(`[seed] cópia de segurança antes de migrar: ${backupBeforeMigration(db, config.backupDir, pending[0]!)}`);
migrate(db);
const r = seedContent(db, goals);
const plan = organizeContent(db, enemCurriculum);
console.log(`[seed] plano: ${plan.areas} áreas, ${plan.subjects} matérias, ${plan.units} unidades, ${plan.topics} tópicos`);
console.log(
  `[seed] ${r.goals} objetivos, ${r.subjects} disciplinas, ${r.topics} tópicos, ${r.lessons} lições, ${r.questions} questões`,
);
if (r.orphanedQuestionKeys.length) {
  console.warn(`[seed] atenção: ${r.orphanedQuestionKeys.length} questão(ões) no banco fora do conteúdo atual:`);
  for (const k of r.orphanedQuestionKeys) console.warn('  -', k);
}
db.close();
