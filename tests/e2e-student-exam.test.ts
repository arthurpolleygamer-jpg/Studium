/** E2E (Chromium): app do estudante, simulados. Pula sem Playwright/Chromium. */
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

describe('app do estudante: simulados (E2E)', { timeout: 180_000 }, () => {
  let now = NOW; let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out }, () => now);
  });
  after(async () => { await browser?.close(); await s?.close(); if (out) fs.rmSync(out, { recursive: true, force: true }); });

  async function page(viewport = MOBILE, extra: Record<string, unknown> = {}): Promise<any> {
    const ctx = await browser.newContext({ viewport, locale: 'pt-BR', timezoneId: 'America/Manaus', ...extra });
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
    const c = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: 'Fol Ga', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 5 })).status, 200); return { c, id: (s.db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any).id as number };
  }
  const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const axe = async (p: any) => { await p.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))'); await p.evaluate(AXE); assert.deepEqual(await p.evaluate("axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(' | ')))"), []); };
  const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any; const key = (q: number) => one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q).p as number;
  let Q: number[] = []; let E = 0;
  const seed = () => { if (E) return; Q = (s.db.prepare("SELECT id FROM questions WHERE status = 'published' ORDER BY id LIMIT 4").all() as any[]).map((r) => r.id); E = Number(s.db.prepare("INSERT INTO exams (title, description, duration_minutes) VALUES ('Simulado de Matemática', 'Quatro questões para treinar o ritmo.', 30)").run().lastInsertRowid); Q.forEach((q, i) => s.db.prepare('INSERT INTO exam_questions (exam_id, position, question_id) VALUES (?, ?, ?)').run(E, i, q)); };
  const start = async (email: string, vp = MOBILE) => { now = NOW; const u = await student(email); const p = await page(vp); await login(p, email); await p.waitForSelector('h1:has-text("Hoje")'); return { ...u, p }; };
  const begin = async (p: any) => { await p.click('nav a:has-text("Simulados")'); await p.waitForSelector('section[aria-label="Simulado de Matemática"]'); await p.click('button:has-text("Começar")'); await p.waitForSelector('text=O tempo não para'); await p.click('button:has-text("Começar agora")'); await p.waitForSelector('.exam-clock'); };
  const saved = async (email: string) => (s.db.prepare("SELECT json_extract(x.response, '$.position') s, x.flagged f FROM answers x JOIN attempts a ON a.id = x.attempt_id JOIN users u ON u.id = a.user_id WHERE u.email = ? ORDER BY a.id DESC, x.position LIMIT 4").all(email) as any[]).map((r) => [r.s, r.f]);
  const until = async (f: () => Promise<boolean>) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail('condição não atingida'); };

  it('lista vazia; depois: começar, responder, mudar, marcar, recarregar, mapa, entregar e ver a correção', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { p } = await start('prova@t.com'); await p.click('nav a:has-text("Simulados")'); await p.waitForSelector('text=Nenhum simulado por enquanto'); await axe(p); seed(); await p.click('nav a:has-text("Hoje")'); await p.click('nav a:has-text("Simulados")'); await p.waitForSelector('section[aria-label="Simulado de Matemática"]'); await shot(p, 'e1-lista'); await p.click('nav a:has-text("Hoje")');
    await begin(p); assert.match(await p.locator('.exam-clock').innerText(), /^(30:00|29:5\d)$/); assert.equal(await p.title(), 'Prova · STUDIUM'); assert.equal(await p.locator('nav').count(), 0); await axe(p);
    await p.locator('.opt').nth((key(Q[0]!) + 1) % 4).click(); await p.locator('.opt').nth(key(Q[0]!)).click(); await p.click('button:has-text("Marcar para rever")'); assert.equal(await p.locator('.opt.correct, .opt.wrong, .sheet').count(), 0, 'nenhum sinal de certo ou errado'); await shot(p, 'e2-prova');
    await p.click('button:has-text("Próxima")'); await p.waitForSelector('text=Questão 2 de 4'); assert.match(await p.evaluate('document.activeElement.className'), /q-prompt/); await p.locator('.opt').nth((key(Q[1]!) + 1) % 4).click(); await until(async () => JSON.stringify(await saved('prova@t.com')) === JSON.stringify([[key(Q[0]!), 1], [(key(Q[1]!) + 1) % 4, 0], [null, 0], [null, 0]]));
    now = new Date(NOW.getTime() + 10 * 60_000); await p.reload(); await p.waitForSelector('text=Questão 3 de 4'); assert.match(await p.locator('.exam-clock').innerText(), /^(20:00|19:5\d)$/, 'recarregar não devolve tempo'); await p.click('button:has-text("Anterior")'); await p.waitForSelector('text=Questão 2 de 4'); assert.equal(await p.locator('.opt.on').count(), 1);
    await p.click('a[aria-label^="Sair da prova"]'); await p.waitForSelector('a:has-text("Continuar prova")'); await p.click('nav a:has-text("Hoje")'); await p.waitForSelector('[aria-label="Simulado em andamento"]'); await axe(p); await p.click('[aria-label="Simulado em andamento"] a'); await p.waitForSelector('.exam-clock');
    await p.click('button:has-text("Respostas")'); await p.waitForSelector('.exam-map'); assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.exam-cell')].map(e => e.getAttribute('aria-label'))"), ['Questão 1, respondida, para rever', 'Questão 2, respondida', 'Questão 3, em branco', 'Questão 4, em branco']); assert.match(await text(p), /2 de 4 respondidas · 1 para rever.*Você deixou 2 questões em branco/); await axe(p); await shot(p, 'e3-mapa'); await noHScroll(p);
    await p.click('.exam-cell >> nth=2'); await p.waitForSelector('text=Questão 3 de 4'); await p.locator('.opt').nth(key(Q[2]!)).click(); await p.click('button:has-text("Próxima")'); await p.click('button:has-text("Revisar e entregar")'); assert.match(await text(p), /Você deixou 1 questão em branco/); await p.click('button:has-text("Entregar prova")');
    await p.waitForSelector('h1:has-text("2 de 4 corretas")'); const b = await text(p); assert.match(b, /Prova entregue em 10 min/); assert.match(b, /Não é a nota do ENEM/); assert.match(b, /Não acertei \(2\)/); assert.equal(await p.locator('.mistake').count(), 2); assert.match(b, /Em branco/); await axe(p); await noHScroll(p); await shot(p, 'e4-resultado');
    await p.click('[role=tab]:has-text("Todas (4)")'); assert.equal(await p.locator('.mistake').count(), 4); await p.click('a:has-text("Voltar aos simulados")'); await p.waitForSelector('.exam-history a:has-text("2 de 4")'); assert.equal(await p.locator('button:has-text("Fazer de novo")').count(), 1); assert.deepEqual(p.errors, []);
  });

  it('sem internet: a resposta fica na tela, avisa e é salva quando a rede volta; entregar com pendência não perde nada', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    seed(); const { p } = await start('rede@t.com'); await begin(p); await p.route('**/answers', (r: any) => r.abort()); await p.locator('.opt').nth(2).click(); await p.waitForSelector('text=ainda não foi salva'); assert.equal(await p.locator('.opt.on').count(), 1); assert.deepEqual((await saved('rede@t.com'))[0], [null, 0]);
    await p.click('button:has-text("Respostas")'); await p.click('button:has-text("Entregar prova")'); await p.waitForSelector('text=Algumas respostas ainda não foram salvas'); assert.equal(one("SELECT COUNT(*) n FROM attempts a JOIN users u ON u.id = a.user_id WHERE u.email = 'rede@t.com' AND finished_at IS NOT NULL").n, 0);
    await p.unroute('**/answers'); await p.evaluate("window.dispatchEvent(new Event('online'))"); await until(async () => (await saved('rede@t.com'))[0]![0] === 2); await p.waitForSelector('text=ainda não foi salva', { state: 'detached' }); await p.click('button:has-text("Entregar prova")'); await p.waitForSelector('.exam-result');
  });

  it('tempo acaba com a prova aberta: entrega sozinha o que foi respondido; voltar à tela reconfere a hora', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    seed(); const { p } = await start('tempo@t.com'); await begin(p); await p.locator('.opt').nth(key(Q[0]!)).click(); await until(async () => (await saved('tempo@t.com'))[0]![0] === key(Q[0]!));
    now = new Date(NOW.getTime() + 25 * 60_000 + 30_000); await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await p.waitForSelector('.exam-clock.low'); assert.match(await p.locator('.exam-clock').innerText(), /^04:[23]\d$/);
    now = new Date(NOW.getTime() + 30 * 60_000 - 1500); await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await until(async () => /^00:0[12]$/.test(await p.locator('.exam-clock').innerText().catch(() => ''))); now = new Date(NOW.getTime() + 30 * 60_000 + 200);
    await p.waitForSelector('text=O tempo acabou'); assert.match(await text(p), /1 de 4 corretas/); assert.deepEqual(p.errors, []); now = NOW;
  });
});
