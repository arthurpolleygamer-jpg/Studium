import path from 'node:path';

export interface Config {
  port: number;
  /** Caminho do arquivo SQLite, ou ':memory:' (usado nos testes). */
  dbPath: string;
  /** Pasta dos backups do banco (fora de webDir; arquivos 0600, nunca servidos pela API). */
  backupDir: string;
  /** Quantos backups manter. */
  backupKeep: number;
  /** Diretório com o front-end já compilado. */
  webDir: string;
  /** Sessão válida por quantos dias. */
  sessionDays: number;
  /** Cookies 'Secure' (exige HTTPS). Ligue em produção. */
  secureCookies: boolean;
  /** Cabeçalho em que o proxy da hospedagem informa o IP real (ex.: 'fly-client-ip'). Vazio = sem proxy. */
  clientIpHeader: string;
  /** Provedor de pagamento: 'none' (desligado, padrão) ou 'fake' (SANDBOX, não cobra ninguém). */
  billingProvider: 'none' | 'fake';
  /** Segredo da assinatura dos webhooks. Sem ele o webhook não funciona (nada é ativado por engano). */
  billingWebhookSecret: string;
  /** Modelo de IA: 'none' (desligado, padrão) ou 'fake' (SANDBOX: texto de marcação que nunca pode ser publicado). */
  aiProvider: 'none' | 'fake';
}

const root = path.resolve(import.meta.dirname, '..', '..');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    dbPath: env.STUDIUM_DB ?? path.join(root, 'data', 'studium.db'),
    backupDir: env.STUDIUM_BACKUP_DIR ?? path.join(root, 'data', 'backups'),
    backupKeep: Number(env.STUDIUM_BACKUP_KEEP ?? 14),
    webDir: env.STUDIUM_WEB_DIR ?? path.join(root, 'dist', 'web'),
    sessionDays: Number(env.STUDIUM_SESSION_DAYS ?? 30),
    secureCookies: env.STUDIUM_SECURE_COOKIES === '1',
    clientIpHeader: (env.STUDIUM_CLIENT_IP_HEADER ?? '').trim().toLowerCase(),
    billingProvider: env.STUDIUM_BILLING_PROVIDER === 'fake' ? 'fake' : 'none',
    billingWebhookSecret: env.STUDIUM_BILLING_WEBHOOK_SECRET ?? '',
    aiProvider: env.STUDIUM_AI_PROVIDER === 'fake' ? 'fake' : 'none',
  };
}
