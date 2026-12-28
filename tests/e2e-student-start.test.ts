/** E2E (Chromium): app do estudante, etapa 7.0 (entrar, criar conta, objetivo, "Hoje"). Pula sem Playwright/Chromium. */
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

describe('app do estudante: começo (E2E)', { timeout: 180_000 }, () => {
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

  it('boas-vindas → cadastro; erros de login e de cadastro aparecem; cadastro leva ao objetivo', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await page();
    await p.goto(`${s.baseUrl}/`); await p.waitForSelector('h1:has-text("Sua prova, em pequenos passos.")');
    await noHScroll(p); await shot(p, '40-boas-vindas');
    await p.click('button:has-text("Já tenho conta")'); await p.waitForSelector('button[role=tab][aria-selected=true]:has-text("Entrar")');
    await p.fill('input[name=email]', 'ninguem@t.com'); await p.fill('input[name=password]', 'qualquer-senha'); await p.click('button[type=submit]');
    await p.waitForSelector('[role=alert]'); assert.match(await text(p), /incorret|inválid|e-mail ou senha/i);
    assert.equal(await p.locator('input[name=name]').count(), 0, 'continua na tela de entrar');
    await shot(p, '41-entrar-erro');

    await p.click('button[aria-label=Voltar]'); await p.waitForSelector('h1:has-text("Sua prova")'); // voltar leva às boas-vindas
    await p.click('button:has-text("Começar")'); await p.waitForSelector('h1:has-text("Crie sua conta")');
    await p.fill('input[name=name]', 'Maria da Silva'); await p.fill('input[name=email]', 'maria@t.com'); await p.fill('input[name=password]', 'curta'); await p.click('button[type=submit]');
    await p.waitForSelector('[role=alert]'); assert.match(await text(p), /ao menos 8 caracteres/);
    await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
    await p.waitForSelector('h1:has-text("Qual é o seu objetivo?")'); await noHScroll(p); await shot(p, '42-objetivo');
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'maria@t.com', password: PASS })).body.user.timezone, 'America/Manaus', 'fuso do navegador gravado no cadastro');
    assert.deepEqual(p.errors, []);
  });

  it('objetivo em 2 passos: exige escolha; "em breve" não seleciona; data é opcional; salvar leva a "Hoje" com dados da API; sessão por cookie', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const off = s.db.prepare('SELECT slug FROM goals WHERE available = 0 LIMIT 1').get() as { slug: string }; assert.ok(off, 'o seed tem objetivo "em breve"');
    const p = await page(); await login(p, 'maria@t.com');
    await p.waitForSelector('h1:has-text("Qual é o seu objetivo?")'); assert.match(await text(p), /1 de 2/);
    await p.click('button:has-text("Continuar")'); await p.waitForSelector('[role=alert]:has-text("Escolha o seu objetivo")');
    assert.equal(await p.locator(`input[name=goal][value="${off.slug}"]`).isDisabled(), true); assert.match(await text(p), /Em breve/);
    await p.check('input[name=goal][value=enem]'); await p.check('input[name=minutes][value="10"]');
    await p.click('button:has-text("Continuar")'); await p.waitForSelector('h1:has-text("Quando é a sua prova?")'); assert.match(await text(p), /2 de 2/); await shot(p, '43-data-da-prova');
    assert.equal(await p.locator('button:has-text("Começar a estudar")').isDisabled(), true, 'sem data, o botão principal espera');
    await p.click('button[aria-label=Voltar]'); await p.waitForSelector('h1:has-text("Qual é o seu objetivo?")');
    assert.equal(await p.locator('input[name=goal][value=enem]').isChecked(), true, 'voltar preserva a escolha');
    await p.click('button:has-text("Continuar")'); await p.fill('input[name=examDate]', '2027-03-01'); await p.click('button:has-text("Começar a estudar")');
    await p.waitForSelector('h1:has-text("Hoje")');

    const api = await p.evaluate(async () => (await fetch('/api/today')).json());
    const body = await text(p);
    assert.equal(api.goal.daysUntilExam, 71); assert.match(body, /Bo(m dia|a tarde|a noite), Maria/); assert.match(body, /Meta do dia · ENEM/i); // o rótulo é exibido em caixa alta (CSS)
    assert.match(body, /0 de 12 questões/); assert.match(body, /Faltam 12 para cumprir a meta/); assert.match(body, /prova em 71 dias/i);
    assert.equal(await p.locator('[aria-label="Sequência: 0 dias"]').count(), 1); assert.equal(await p.locator('[aria-label="0 pontos de experiência"]').count(), 1);
    assert.equal(await p.locator('[aria-label="Semana: 0 de 7 dias estudados"]').count(), 1);
    assert.equal(await p.locator('.day').count(), 7); assert.equal(await p.locator('.day.today').count(), 1);
    assert.match(await p.locator('.day.today').getAttribute('aria-label'), /^domingo, hoje/); // 20/12/2026 é domingo
    assert.match(body, new RegExp(`Continuar trilha ${api.next.lessonTitle}`, 'i')); assert.match(body, new RegExp(`${api.next.subjectName} · ${api.next.topicName}`));
    assert.equal(await p.locator('section[aria-label=Revisões]').count(), 0, 'sem revisões pendentes não mostra o cartão');
    await noHScroll(p); await shot(p, '44-hoje-celular');

    await p.reload(); await p.waitForSelector('h1:has-text("Hoje")'); // sessão por cookie: sem novo login nem onboarding
    await p.click('nav a:has-text("Perfil")'); await p.click('a[aria-label=Configurações]'); await p.click('button:has-text("Sair da conta")'); await p.waitForSelector('h1:has-text("Sua prova")');
    await p.goto(`${s.baseUrl}/hoje`); await p.waitForSelector('h1:has-text("Sua prova")'); // sem sessão, rota protegida cai nas boas-vindas
    assert.deepEqual(p.errors, []);
  });

  it('pular a data da prova salva sem data (a tela não mostra "prova em")', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Caio Pula', email: 'caio@t.com', password: PASS })).status, 201);
    const p = await page(); await login(p, 'caio@t.com');
    await p.waitForSelector('h1:has-text("Qual é o seu objetivo?")'); await p.check('input[name=goal][value=enem]'); await p.check('input[name=minutes][value="20"]');
    await p.click('button:has-text("Continuar")'); await p.click('button:has-text("Pular")'); await p.waitForSelector('h1:has-text("Hoje")');
    const body = await text(p); assert.match(body, /0 de 24 questões/); assert.doesNotMatch(body, /prova em|a prova é hoje/i);
    assert.equal(((await c.post('/api/auth/login', { email: 'caio@t.com', password: PASS })).status), 200);
    assert.equal((await c.get('/api/me/goal')).body.goal.examDate, null);
  });

  it('quem já estudou vê sequência, meta, XP, semana e revisões reais; desktop também cabe', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'João Pedro', email: 'joao@t.com', password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 5 })).status, 200);
    const next = (await c.get('/api/today')).body.next;
    const att = (await c.post(`/api/lessons/${next.lessonId}/attempts`)).body;
    for (const q of att.questions.slice(0, 3)) assert.equal((await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: 0 })).status, 200);
    const uid = (s.db.prepare("SELECT id FROM users WHERE email = 'joao@t.com'").get() as { id: number }).id;
    for (const q of att.questions.slice(0, 2)) s.db.prepare("INSERT OR REPLACE INTO review_items (user_id, question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on) VALUES (?, ?, 1.0, 1, '2026-12-20', 1, 1, '2026-12-19')").run(uid, q.id);
    const api = (await c.get('/api/today')).body;
    assert.equal(api.daily.done, 3); assert.equal(api.streak.current, 1); assert.equal(api.reviewsDue, 2);

    const p = await page(DESKTOP); await login(p, 'joao@t.com');
    await p.waitForSelector('h1:has-text("Hoje")'); const body = await text(p);
    assert.match(body, /3 de 6 questões/); assert.match(body, /Faltam 3 para cumprir a meta/); assert.match(body, /Retomar lição/i);
    assert.equal(await p.locator('[aria-label="Sequência: 1 dia"]').count(), 1);
    assert.equal(await p.locator(`[aria-label="${api.xp.totalXp} pontos de experiência"]`).count(), 1);
    assert.equal(await p.locator('[aria-label="Semana: 1 de 7 dias estudados"]').count(), 1); assert.equal(await p.locator('.dot.done').count(), 1);
    assert.match(await text(p), /2 questões prontas para revisar/);
    assert.equal(await p.locator('[role=img][aria-label="Meta diária: 3 de 6 questões"]').count(), 1); assert.match(body, /50%/);
    await noHScroll(p); await shot(p, '45-hoje-desktop');
    assert.deepEqual(p.errors, []);
  });

  it('meta ultrapassada: mostra bônus e o anel nunca passa de 100%', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Ana Bônus', email: 'ana@t.com', password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 5 })).status, 200); // meta = 6 questões
    const uid = (s.db.prepare("SELECT id FROM users WHERE email = 'ana@t.com'").get() as { id: number }).id;
    s.db.prepare("INSERT INTO study_days (user_id, day, answers) VALUES (?, '2026-12-20', 7)").run(uid); // fonte real do "feito hoje"
    const p = await page(); await login(p, 'ana@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    const b = await text(p);
    assert.match(b, /7 de 6 questões/); assert.match(b, /Meta cumprida/); assert.match(b, /100%/); assert.doesNotMatch(b, /117%/);
    assert.equal(await p.locator('.dot.done').count(), 1, 'hoje (domingo) conta na semana');
  });

  it('erro do servidor NÃO vira "sessão expirada": mostra o erro e permite tentar de novo', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await page(); await login(p, 'joao@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.route('**/api/me/goal', (r: any) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'internal', message: 'Erro interno.' } }) }));
    await p.reload(); await p.waitForSelector('[role=alert]'); assert.match(await text(p), /Erro interno/);
    assert.equal(await p.locator('h1:has-text("Sua prova")').count(), 0, 'não mostra as boas-vindas');
    await p.unroute('**/api/me/goal'); await p.click('button:has-text("Tentar de novo")'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.goto(`${s.baseUrl}/nada-aqui`); await p.waitForSelector('h1:has-text("Página não encontrada")'); await shot(p, '46-404');
  });

  it('conta da equipe com senha temporária é levada ao painel, não ao app', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Ed Itor', email: 'ed@t.com', password: PASS })).status, 201);
    s.db.prepare("UPDATE users SET role = 'editor', must_change_password = 1 WHERE email = 'ed@t.com'").run();
    const p = await page(); await login(p, 'ed@t.com');
    await p.waitForSelector('a:has-text("Ir para o painel")'); assert.equal(await p.locator('a:has-text("Ir para o painel")').getAttribute('href'), '/admin');
  });

  it('toque: botões e campos têm pelo menos 44 px no celular (boas-vindas, entrar, objetivo)', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await page(); await p.goto(`${s.baseUrl}/`); await p.waitForSelector('h1:has-text("Sua prova")');
    /** Espera a entrada terminar: com o bloco deslizando em fração de pixel, um botão de 44 px exatos pode medir 43,99. */
    const big = async (sel: string) => { await p.evaluate('Promise.all(document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => 0)))'); for (const el of await p.locator(sel).all()) assert.ok((await el.boundingBox()).height >= 44, `${sel} < 44px`); };
    await big('button');
    await p.click('button:has-text("Já tenho conta")'); await p.waitForSelector('button[role=tab]'); await big('button[role=tab], input[name=email], input[name=password], button[type=submit], button[aria-label=Voltar]');
  });
});
