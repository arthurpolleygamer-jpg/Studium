/** E2E (Chromium): app do estudante, questões com fórmulas, tabela e imagem. Pula sem Playwright/Chromium. */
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

const IMG = path.resolve('src/web/pwa/icons/icon-192.png');

describe('app do estudante: questões ricas (E2E)', { timeout: 180_000 }, () => {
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
  async function staff(email: string, role: string) { const c = new Client(s.baseUrl); await c.post('/api/auth/register', { name: role, email, password: PASS }); s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email); return c; }
  const TEXT = 'O gráfico mostra a posição de um móvel.\n\n| t (s) | x (m) |\n|---|---|\n| 1 | 3 |\n\n[imagem]\n\nQual é o valor de $v = \\frac{\\Delta x}{\\Delta t}$? O bilhete custa R$ 5,00.';

  it('editor escreve com prévia, equipe aprova e publica; aluno vê fórmula, tabela e imagem no lugar certo, amplia, responde e revê o erro', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const ed = await staff('ed@t.com', 'editor'); const rev = await staff('rev@t.com', 'reviewer'); const adm = await staff('adm@t.com', 'admin'); const { c } = await student('rica@t.com'); const lesson = (await c.get('/api/trail')).body.next.lessonId as number;
    const a = await page(DESKTOP); await a.goto(`${s.baseUrl}/admin`); await a.fill('input[type=email]', 'ed@t.com'); await a.fill('input[type=password]', PASS); await a.click('button[type=submit]'); await a.click('a:has-text("Nova questão")'); await a.waitForSelector('select[name=lessonId]');
    await a.selectOption('select[name=lessonId]', String(lesson)); await a.fill('textarea[name=prompt]', TEXT); for (const [i, o] of ['$\\frac{3}{1}$ m/s', '**2** m/s', '1 m/s', '[link](https://x.y)'].entries()) await a.fill(`input[name=option${i}]`, o); await a.click('text=+ Adicionar alternativa E'); await a.fill('input[name=option4]', 'Nenhum dos valores anteriores'); await a.fill('textarea[name=explanation]', 'Usamos $v = 3$.\nPortanto, 3 m/s.');
    await a.click('button:has-text("Salvar e enviar para revisão")'); await a.waitForSelector('text=nenhuma imagem foi enviada'); // pede [imagem] sem ter imagem
    await a.setInputFiles('input[name=image]', IMG); await a.waitForSelector('text=texto alternativo da imagem'); await a.fill('input[name=alt]', 'Reta crescente de zero a três metros'); await a.setInputFiles('input[name=image]', IMG); await a.waitForSelector('fieldset img.thumb');
    await a.click('button:has-text("Ver como o aluno vê")'); await a.waitForSelector('[data-testid=question-preview] .katex'); assert.equal(await a.locator('[data-testid=question-preview] td').count(), 2); await shot(a, 'q1-editor'); await a.click('button:has-text("Salvar e enviar para revisão")'); await a.waitForURL(/\/admin\/revisoes\/\d+$/); await a.waitForSelector('.q-preview .katex'); const id = Number(a.url().split('/').pop());
    const media = (s.db.prepare('SELECT MAX(id) i FROM media').get() as any).i as number; assert.equal((await c.get(`/api/media/${media}`)).status, 404, 'antes de publicar, aluno não vê a imagem');
    assert.equal((await rev.post(`/api/admin/revisions/${id}/approve`)).status, 200); assert.equal((await adm.post(`/api/admin/revisions/${id}/publish`)).status, 200); const qid = (s.db.prepare('SELECT entity_id e FROM cms_revisions WHERE id = ?').get(id) as any).e as number;
    s.db.prepare('UPDATE questions SET position = 0 WHERE id = ?').run(qid);

    const p = await page(); await login(p, 'rica@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/licao/${lesson}/questoes`); await p.waitForSelector('.q-prompt .katex'); await p.waitForSelector('.opt .katex');
    assert.equal(Number(await p.locator('.opt').first().getAttribute('data-q')), qid); const kinds = await p.evaluate("[...document.querySelectorAll('.q-prompt table, .q-prompt .q-image > img, .q-prompt .katex')].map(e => e.tagName)"); assert.deepEqual(kinds, ['TABLE', 'IMG', 'SPAN'], 'tabela, imagem e só depois a pergunta');
    assert.equal(await p.locator('.q-image > img').getAttribute('alt'), 'Reta crescente de zero a três metros'); assert.ok((await p.evaluate("document.querySelector('.q-image > img').naturalWidth")) > 0); const b = await text(p); assert.match(b, /custa R\$ 5,00/); assert.doesNotMatch(b, /\[imagem\]|\*\*|\\frac\{3\}|\|---/);
    assert.equal(await p.locator('.opt a').count(), 0, 'alternativa não vira link'); assert.equal(await p.locator('.opt').count(), 5, 'questão com 5 alternativas'); assert.match(await p.locator('.opt').nth(4).innerText(), /^E\s+Nenhum/); assert.equal(await p.locator('h1').innerText(), 'Questão 1 de 5'); assert.match(await p.locator('.opt').nth(1).innerText(), /2 m\/s/); await axe(p); await noHScroll(p); await shot(p, 'q2-aluno');
    await p.click('button:has-text("Ampliar imagem")'); await p.waitForSelector('dialog[open]'); assert.ok((await p.locator('.zoom-scroll img').boundingBox()).width >= 700); await p.keyboard.press('Escape'); await p.waitForSelector('dialog[open]', { state: 'detached' }).catch(() => {}); assert.equal(await p.locator('dialog[open]').count(), 0);
    await p.locator('.opt').nth(1).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet .katex'); assert.equal(await p.locator('.sheet .explain br').count(), 1, 'quebra de linha respeitada'); await axe(p); await p.click('.sheet-btn');
    for (;;) { await p.waitForSelector('button:has-text("Verificar"), .result'); if (await p.locator('.result').count()) break; await p.locator('.opt').first().click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); await p.click('.sheet-btn'); await p.waitForSelector('.sheet', { state: 'detached' }); }
    await p.click('button:has-text("Ver o que errei")'); await p.waitForSelector('.mistake .katex'); assert.equal(await p.locator('.mistake .q-image > img').count(), 1); await axe(p); await shot(p, 'q3-erros');
    now = new Date('2026-12-21T15:00:00Z'); await p.goto(`${s.baseUrl}/revisar`); await p.waitForSelector('.review-card'); for (let i = 0; i < 6 && Number(await p.locator('.opt').first().getAttribute('data-q')) !== qid; i++) { await p.locator('.opt').first().click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); await p.click('.sheet-btn'); await p.waitForSelector('.sheet', { state: 'detached' }); } await p.waitForSelector('.review-card .katex'); assert.equal(await p.locator('.review-card .q-image > img').count(), 1);
    // arquivada: a imagem volta a ser privada
    assert.equal((await c.get(`/api/media/${media}`)).status, 200); s.db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(qid); assert.equal((await c.get(`/api/media/${media}`)).status, 404); assert.deepEqual([...p.errors, ...a.errors], []); now = NOW; void ed;
  });

  it('questão comum não baixa o renderizador; imagem que falha vira descrição', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c } = await student('leve@t.com'); const lesson = (await c.get('/api/trail')).body.next.lessonId; const p = await page(); const urls: string[] = []; p.on('request', (r: any) => urls.push(r.url())); await login(p, 'leve@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/licao/${lesson}/questoes`); await p.waitForSelector('h1.q-prompt'); await p.waitForLoadState('networkidle'); assert.equal(urls.filter((u) => /Markdown|katex/i.test(u)).length, 0);
    const q = Number(await p.locator('.opt').first().getAttribute('data-q')); const m = (s.db.prepare('SELECT MAX(id) i FROM media').get() as any).i; s.db.prepare('UPDATE questions SET media_id = ? WHERE id = ?').run(m, q); await p.route('**/api/media/**', (r: any) => r.abort()); await p.reload(); await p.waitForSelector('text=A imagem não carregou. Descrição: Reta crescente'); s.db.prepare('UPDATE questions SET media_id = NULL WHERE id = ?').run(q);
  });
});
