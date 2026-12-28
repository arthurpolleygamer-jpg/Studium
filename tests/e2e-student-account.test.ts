/** E2E (Chromium): app do estudante, exportar dados e excluir conta. Pula sem Playwright/Chromium. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const PASS = 'senha-forte-123'; const NOW = new Date('2026-12-20T15:00:00Z');
const MOBILE = { width: 390, height: 844 }; const DESKTOP = { width: 1200, height: 900 };

describe('app do estudante: dados e conta (E2E)', { timeout: 180_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out }, () => NOW);
  });
  after(async () => { await browser?.close(); await s?.close(); if (out) fs.rmSync(out, { recursive: true, force: true }); });

  async function page(viewport = MOBILE): Promise<any> {
    const ctx = await browser.newContext({ viewport, locale: 'pt-BR', timezoneId: 'America/Manaus' });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 4\d\d|status of 500/.test(m.text())) p.errors.push(m.text()); });
    return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))'); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }
  const noHScroll = async (p: any) => assert.ok(await p.evaluate('Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll(\'main\')].map(m => Math.round(m.offsetLeft + m.scrollWidth))) <= document.documentElement.clientWidth'), 'rolagem horizontal indevida');
  const text = async (p: any) => (await p.locator('body').innerText()).replace(/\s+/g, ' ');

  async function login(p: any, email: string) {
    await p.goto(`${s.baseUrl}/`); await p.click('button:has-text("Já tenho conta")');
    await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
  }

  async function student(email: string) {
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Dora Dados', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200); return c;
  }
  const exists = (email: string) => (s.db.prepare('SELECT COUNT(*) n FROM users WHERE email = ?').get(email) as any).n === 1;

  it('baixa os próprios dados; excluir exige a senha certa; depois volta às boas-vindas e a conta não existe mais', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student('dora@t.com'); const p = await page(); await login(p, 'dora@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.click('nav a:has-text("Perfil")'); await p.click('a[aria-label=Configurações]');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('button:has-text("Baixar meus dados")')]);
    assert.equal(dl.suggestedFilename(), 'studium-meus-dados-2026-12-20.json'); const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')); assert.equal(data.conta.email, 'dora@t.com'); assert.equal(data.objetivos.length, 1);
    await shot(p, '95-seus-dados');
    await p.click('a:has-text("Excluir conta")'); await p.waitForSelector('h1:has-text("Excluir conta")'); assert.ok(exists('dora@t.com'), 'abrir a tela não exclui'); await shot(p, '96-excluir-conta');
    assert.equal(await p.locator('button:has-text("Excluir minha conta")').isDisabled(), true);
    await p.fill('input[name=password]', 'errada-errada'); await p.click('button:has-text("Excluir minha conta")'); await p.waitForSelector('[role=alert]:has-text("Senha incorreta")'); assert.ok(exists('dora@t.com'));
    await p.fill('input[name=password]', PASS); await p.click('button:has-text("Excluir minha conta")'); await p.waitForSelector('[role=status]:has-text("Sua conta foi excluída.")'); assert.equal(new URL(p.url()).pathname, '/'); assert.ok(!exists('dora@t.com')); await shot(p, '97-conta-excluida');
    await p.click('button:has-text("Já tenho conta")'); await p.fill('input[name=email]', 'dora@t.com'); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]'); await p.waitForSelector('[role=alert]'); assert.match(await text(p), /E-mail ou senha incorretos/);
    assert.deepEqual(p.errors, []);
  });
  it('conta da equipe: explica e não oferece o formulário', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student('prof@t.com'); s.db.prepare("UPDATE users SET role = 'teacher' WHERE email = 'prof@t.com'").run(); const p = await page(); await login(p, 'prof@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/perfil/excluir-conta`);
    await p.waitForSelector('text=só podem ser encerradas por um administrador'); assert.equal(await p.locator('main form').count(), 0);
  });
});
