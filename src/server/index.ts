import { createApp } from './app';
import { loadConfig } from './config';
import { openDb } from './db/connection';
import { migrate, pendingOnExisting } from './db/migrate';
import { backupBeforeMigration } from './modules/cms/backup';
import { purgeExpiredSessions } from './modules/auth/sessions';
import { enemCurriculum } from './modules/content/curriculum';
import { organizeContent } from './modules/content/organize';
import { goals as contentGoals } from './modules/content/enem';
import path from 'node:path';
import { loadDraftTerms } from './modules/engine/dictionary';
import { engineQueue } from './modules/engine/pipeline';
import { seedContent } from './modules/content/seed';

const config = loadConfig();
const db = openDb(config.dbPath);
const pending = pendingOnExisting(db);
if (pending.length) console.log(`[db] cópia de segurança antes de migrar: ${backupBeforeMigration(db, config.backupDir, pending[0]!)}`);
const { applied } = migrate(db);
if (applied.length) console.log(`[db] migrações aplicadas: ${applied.join(', ')}`);

// Conteúdo é versionado no código; a cada partida o banco é atualizado (idempotente).
const seeded = seedContent(db, contentGoals);
organizeContent(db, enemCurriculum);
const drafts = loadDraftTerms(db, path.resolve(import.meta.dirname, '../../content-drafts/termos-etapa-1.txt'));
if (drafts) console.log(`[motor] ${drafts} termos curriculares carregados como RASCUNHO (aguardam conferência no painel)`);
console.log(`[db] conteúdo: ${seeded.lessons} lições, ${seeded.questions} questões`);
if (seeded.skippedCmsLessons) console.log(`[db] ${seeded.skippedCmsLessons} lição(ões) editadas no CMS: o seed não as alterou`);
if (seeded.orphanedQuestionKeys.length) {
  console.warn(`[db] ${seeded.orphanedQuestionKeys.length} questão(ões) no banco fora do conteúdo atual`);
}

// Limpa sessões vencidas na partida e a cada hora.
purgeExpiredSessions(db);
setInterval(() => purgeExpiredSessions(db), 3_600_000).unref();

const resumed = engineQueue(db).resume();
if (resumed) console.log(`[motor] ${resumed} material(is) voltaram para o processamento`);

const server = createApp({ config, db, clock: () => new Date() });
console.log(config.aiProvider === 'fake' ? '[ia] provedor de TESTE ligado (sandbox): gera texto de marcação que o sistema recusa publicar.' : '[ia] IA desligada (sem provedor configurado).');
if (config.billingProvider === 'fake') {
  console.warn(config.billingWebhookSecret.length >= 16
    ? '[billing] provedor de TESTE ligado (sandbox): nenhuma cobrança real acontece.'
    : '[billing] STUDIUM_BILLING_PROVIDER=fake sem STUDIUM_BILLING_WEBHOOK_SECRET (mín. 16 caracteres): pagamentos desligados.');
} else console.log('[billing] pagamentos desligados (sem provedor configurado).');
server.listen(config.port, () => {
  console.log(`[studium] http://localhost:${config.port}  (banco: ${config.dbPath})`);
});

function shutdown(): void {
  engineQueue(db).stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
