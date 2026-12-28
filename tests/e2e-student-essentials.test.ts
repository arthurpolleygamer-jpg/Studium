/** E2E (Chromium): app do estudante, essenciais: aula formatada, erros, avisos, sessão. Pula sem Playwright/Chromium. */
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

describe('app do estudante: essenciais (E2E)', { timeout: 180_000 }, () => {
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
  const key = (qid: number) => (s.db.prepare('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1').get(qid) as any).p as number;
  const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const axe = async (p: any) => { await p.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))'); await p.evaluate(AXE); assert.deepEqual(await p.evaluate("axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(' | ')))"), []); };
  const start = async (email: string, vp = MOBILE) => { now = NOW; const u = await student(email); const p = await page(vp); await login(p, email); await p.waitForSelector('h1:has-text("Hoje")'); return { ...u, p }; };

  it('aula com formatação, lista, tabela e fórmula aparece pronta; símbolos crus e HTML perigoso não', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { c, p } = await start('aula@t.com'); const l = (await c.get('/api/trail')).body.next.lessonId; s.db.prepare('DELETE FROM lesson_blocks WHERE lesson_id = ?').run(l);
    const ins = (n: number, kind: string, body: string) => s.db.prepare('INSERT INTO lesson_blocks (lesson_id, position, kind, body) VALUES (?, ?, ?, ?)').run(l, n, kind, body);
    ins(1, 'text', 'Uma **razão** compara:\n\n- primeiro\n- segundo\n\n$$\\frac{a}{b} = \\frac{c}{d}$$\n\n<script>window.__x=1</script>[clique](javascript:window.__x=2)'); ins(2, 'example', '| Mapa | Real |\n|---|---|\n| 1 cm | 5 km |');
    await p.goto(`${s.baseUrl}/licao/${l}/resumo`); await p.waitForSelector('.katex'); assert.equal(await p.locator('.md strong').innerText(), 'razão'); assert.equal(await p.locator('.md li').count(), 2); assert.equal(await p.locator('.block.example td').count(), 2);
    assert.doesNotMatch(await text(p), /\*\*|\$\$|\|---/); assert.equal(await p.evaluate('window.__x === undefined && !document.querySelector(".md script, .md a[href^=javascript]")'), true); await noHScroll(p); await axe(p); await shot(p, 'g1-aula'); assert.deepEqual(p.errors, []);
    s.db.prepare('DELETE FROM lesson_blocks WHERE lesson_id = ?').run(l);
  });

  it('ver o que errei e reportar problema, do resultado; o painel recebe sem o nome e encerra', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { c, p, id } = await start('erro@t.com'); const l = (await c.get('/api/trail')).body.next.lessonId; await p.goto(`${s.baseUrl}/licao/${l}/questoes`); await p.waitForSelector('.q-prompt'); const total = Number(await p.locator('[role=progressbar]').getAttribute('aria-valuemax')); let wrong = 0;
    for (let i = 0; i < total; i++) { const q = Number(await p.locator('.opt').first().getAttribute('data-q')); if (i === 0) wrong = q; assert.equal(await p.locator('.report-open').count(), 0, 'antes de responder, não aparece'); await p.locator('.opt').nth(i === 0 ? (key(q) + 1) % 4 : key(q)).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); await p.click('.sheet-btn'); await p.waitForSelector(i === total - 1 ? '.result' : 'button:has-text("Verificar")'); }
    await p.click('button:has-text("Ver o que errei")'); await p.waitForSelector('.mistake'); assert.equal(await p.locator('.mistake').count(), 1); const lab = (pos: number) => (s.db.prepare('SELECT label l FROM question_options WHERE question_id = ? AND position = ?').get(wrong, pos) as any).l; const m = (await p.locator('.mistake').innerText()).replace(/\s+/g, ' '); assert.ok(m.includes(`Sua resposta: ${lab((key(wrong) + 1) % 4)}`) && m.includes(`Certa: ${lab(key(wrong))}`));
    await p.click('.mistake .report-open'); await p.click('.report button[type=submit]'); await p.waitForSelector('.report [role=alert]:has-text("Escolha o que está errado")'); await p.check('.report input[value=other]'); await p.click('.report button[type=submit]'); await p.waitForSelector('.report [role=alert]:has-text("Conte o que está errado")');
    await p.fill('.report textarea', 'A escala do mapa não bate'); assert.equal(await p.locator('.report [role=alert]').count(), 0, 'o erro some ao corrigir'); await axe(p); await shot(p, 'g2-errei-reportar'); await p.click('.report button[type=submit]'); await p.waitForSelector('.report-sent'); assert.equal((s.db.prepare('SELECT COUNT(*) n FROM question_reports WHERE user_id = ? AND question_id = ?').get(id, wrong) as any).n, 1); await noHScroll(p); assert.deepEqual(p.errors, []);

    const ed = new Client(s.baseUrl); await ed.post('/api/auth/register', { name: 'Ed', email: 'edi@t.com', password: PASS }); s.db.prepare("UPDATE users SET role = 'editor' WHERE email = 'edi@t.com'").run();
    const a = await page(DESKTOP); await a.goto(`${s.baseUrl}/admin`); await a.fill('input[type=email]', 'edi@t.com'); await a.fill('input[type=password]', PASS); await a.click('button[type=submit]'); await a.click('a:has-text("Avisos dos alunos")'); await a.waitForSelector(`section[aria-label="Questão ${wrong}"]`); const b = await text(a); assert.match(b, /A escala do mapa não bate/); assert.doesNotMatch(b, /erro@t\.com|Fol Ga/); await shot(a, 'g3-painel-avisos');
    await a.click('button:has-text("Encerrar 1 aviso")'); await a.waitForSelector('text=Nenhum aviso em aberto'); assert.deepEqual(a.errors, []);
  });

  it('sessão encerrada no meio do uso: vai ao login com aviso e volta para a mesma tela; sair de propósito não mostra o aviso', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { p, id } = await start('sessao@t.com'); await p.click('nav a:has-text("Perfil")'); await p.waitForSelector('.level'); s.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id); await p.click('a:has-text("Estatísticas completas")');
    await p.waitForSelector('.banner:has-text("Sua sessão terminou")'); assert.equal(await p.locator('[role=tab][aria-selected=true]').innerText(), 'Entrar'); await p.fill('input[name=email]', 'sessao@t.com'); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]'); await p.waitForSelector('h1:has-text("Estatísticas")');
    await p.goto(`${s.baseUrl}/perfil/configuracoes`); // uma resposta 401 atrasada durante a saída não pode parecer sessão perdida
    await p.route('**/api/auth/logout', async (r: any) => { await p.evaluate("window.dispatchEvent(new Event('studium:sessao-encerrada'))"); await r.continue(); }); await p.click('button:has-text("Sair da conta")'); await p.waitForSelector('h1:has-text("Sua prova")'); assert.equal(await p.locator('.banner').count(), 0, 'sair de propósito não avisa'); await p.click('button:has-text("Já tenho conta")'); await p.waitForSelector('input[name=email]'); assert.equal(await p.locator('.banner').count(), 0);
  });

  it('tela que quebra mostra saída e o resto do app continua; sem o arquivo do app, aviso com "tentar de novo"', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { p } = await start('quebra@t.com'); await p.route('**/api/me/activity**', (r: any) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"days":null}' })); await p.goto(`${s.baseUrl}/perfil/estatisticas`); await p.waitForSelector('h1:has-text("Algo deu errado nesta tela")'); assert.equal(await p.locator('main').count(), 1); assert.equal(await p.locator('nav a').count(), 5); { const b = await p.locator('.crash button').boundingBox(); assert.ok(b.y + b.height < 760, 'botão visível, acima do menu'); } await shot(p, 'g4-erro');
    await p.click('nav a:has-text("Trilha")'); await p.waitForSelector('.detail'); assert.equal(await p.locator('.crash').count(), 0, 'outra tela funciona sem recarregar');
    const q = await page(); await q.route('**/chunks/App-*.js', (r: any) => r.abort()); await q.goto(`${s.baseUrl}/`); await q.waitForSelector('h1:has-text("Não foi possível abrir o app")'); await q.unroute('**/chunks/App-*.js'); await q.click('button:has-text("Tentar de novo")'); await q.waitForSelector('h1:has-text("Sua prova")');
  });

  it('mostrar senha e mudar o nome', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { p, id } = await start('nome@t.com'); await p.goto(`${s.baseUrl}/perfil/configuracoes`); await p.waitForSelector('form[aria-label="Seu nome"]'); assert.equal(await p.locator('button:has-text("Salvar nome")').isDisabled(), true); await p.fill('input[name=name]', 'Bia Nova'); await p.click('button:has-text("Salvar nome")'); await p.waitForSelector('.banner-ok:has-text("Nome salvo")'); assert.equal((s.db.prepare('SELECT name n FROM users WHERE id = ?').get(id) as any).n, 'Bia Nova');
    await axe(p); await p.click('nav a:has-text("Hoje")'); await p.waitForSelector('.week'); assert.match(await text(p), /, Bia /); const f = await page(); await f.goto(`${s.baseUrl}/`); await f.click('button:has-text("Já tenho conta")'); await f.fill('input[name=password]', 'abc12345'); assert.equal(await f.locator('input[name=password]').getAttribute('type'), 'password'); await f.click('button[aria-label="Mostrar senha"]'); assert.equal(await f.locator('input[name=password]').getAttribute('type'), 'text'); assert.equal(await f.inputValue('input[name=password]'), 'abc12345'); await f.click('button[aria-label="Ocultar senha"]'); assert.equal(await f.locator('input[name=password]').getAttribute('type'), 'password');
  });
});
