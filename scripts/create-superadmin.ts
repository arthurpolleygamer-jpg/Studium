/**
 * Cria (ou promove) um superadministrador. Único caminho para esse papel: a API nunca o concede.
 * Uso: npm run admin:create -- --email voce@exemplo.com --name "Seu Nome"
 * A senha vem de STUDIUM_ADMIN_PASSWORD ou é gerada e mostrada UMA vez. A conta exige troca no 1º login.
 */
import { loadConfig } from '../src/server/config';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { createSuperadmin, generateTemporaryPassword } from '../src/server/modules/admin/users';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const email = arg('email')?.trim().toLowerCase();
const name = arg('name')?.trim();
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
  console.error('Uso: npm run admin:create -- --email <email> --name "<nome>"');
  process.exit(1);
}
const fromEnv = process.env['STUDIUM_ADMIN_PASSWORD'];
if (fromEnv !== undefined && (fromEnv.length < 8 || fromEnv.length > 128)) {
  console.error('STUDIUM_ADMIN_PASSWORD deve ter entre 8 e 128 caracteres.');
  process.exit(1);
}
const password = fromEnv ?? generateTemporaryPassword();

const db = openDb(loadConfig().dbPath);
migrate(db);
const { id } = await createSuperadmin(db, { email, name, password });
db.close();
console.log(`[admin] superadministrador #${id} (${email}) pronto. Troca de senha exigida no primeiro acesso.`);
if (fromEnv === undefined) console.log(`[admin] senha temporária (mostrada só agora): ${password}`);
