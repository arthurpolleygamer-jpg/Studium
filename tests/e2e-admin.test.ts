/**
 * Teste de ponta a ponta do painel (Chromium real). Compila o front-end numa pasta temporária,
 * sobe o servidor e percorre o fluxo editorial pela INTERFACE. Pula (sem falhar) se o Playwright
 * ou o Chromium não estiverem disponíveis; screenshots vão para STUDIUM_SHOTS se definido.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) {
    try { const pw = require(spec); return await pw.chromium.launch(); } catch { /* tenta o próximo */ }
  }
  return null;
}
const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const PASS = 'senha-forte-123';

describe('painel administrativo no navegador (E2E)', { timeout: 120_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];

  before(async () => {
    browser = await loadBrowser();
    if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out });
    for (const r of ['editor', 'reviewer', 'admin', 'student'] as Role[]) {
      assert.equal((await new Client(s.baseUrl).post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
  });
  after(async () => { await browser?.close(); await s?.close(); if (out) fs.rmSync(out, { recursive: true, force: true }); });

  async function page(): Promise<any> {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, locale: 'pt-BR' });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 401/.test(m.text())) p.errors.push(m.text()); });
    return p;
  }
  async function login(p: any, who: string, pass = PASS) {
    await p.goto(`${s.baseUrl}/admin`);
    await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', pass);
    await p.click('button[type=submit]');
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }

  it('fluxo completo: editor cria e envia → revisor aprova → admin publica → aluno passa a ver a questão', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const prompt = 'Quanto vale a raiz quadrada de 144?';
    // --- editor
    const e = await page(); await login(e, 'editor');
    await e.waitForSelector('text=Precisa de atenção'); await shot(e, '01-painel');
    await e.click('text=Nova questão');
    const lessonId = one(s, 'SELECT id FROM lessons ORDER BY id LIMIT 1').id;
    await e.selectOption('select[name=lessonId]', String(lessonId));
    await e.fill('textarea[name=prompt]', prompt);
    for (const [i, v] of ['10', '12', '14', '16'].entries()) await e.fill(`input[name=option${i}]`, v);
    await e.check('input[name=correct] >> nth=1');
    await e.fill('textarea[name=explanation]', 'Porque 12 × 12 = 144.');
    await e.fill('input[name=source]', 'autoral'); await shot(e, '02-editor');
    await e.click('text=Salvar e enviar para revisão');
    await e.waitForSelector('text=Em revisão'); await shot(e, '03-detalhe-em-revisao');
    assert.equal(await e.locator('button:has-text("Aprovar")').count(), 0, 'autor não vê "Aprovar"');
    const rid = one(s, "SELECT id FROM cms_revisions WHERE status='in_review'").id;
    assert.equal(one(s, 'SELECT COUNT(*) n FROM questions WHERE prompt = ?', prompt).n, 0, 'ainda não publicado');
    // --- revisor
    const r = await page(); await login(r, 'reviewer'); await r.waitForSelector('text=Precisa de atenção');
    await r.goto(`${s.baseUrl}/admin/revisoes/${rid}`);
    await r.waitForSelector('text=Em revisão');
    assert.equal(await r.locator('button:has-text("Publicar")').count(), 0, 'revisor não publica');
    await r.click('button:has-text("Aprovar")'); await r.waitForSelector('text=Aprovado.');
    // --- admin
    const a = await page(); await login(a, 'admin'); await a.waitForSelector('text=Precisa de atenção');
    await a.goto(`${s.baseUrl}/admin/revisoes?status=approved`);
    await a.click(`text=${prompt}`); await a.waitForSelector('button:has-text("Publicar")');
    a.once('dialog', (d: any) => d.accept());
    await a.click('button:has-text("Publicar")'); await a.waitForSelector('text=Já está disponível para os estudantes');
    await shot(a, '04-publicado');
    const q = one(s, "SELECT * FROM questions WHERE prompt = ? AND status='published'", prompt);
    assert.equal(q.lesson_id, lessonId);
    assert.deepEqual((s.db.prepare('SELECT label, is_correct FROM question_options WHERE question_id=? ORDER BY position').all(q.id) as any[]).map((o) => [o.label, o.is_correct]), [['10', 0], ['12', 1], ['14', 0], ['16', 0]]);
    for (const p of [e, r, a]) assert.deepEqual(p.errors, []);
  });

  it('validação do servidor aparece na tela e nada é publicado', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const e = await page(); await login(e, 'editor');
    await e.click('text=Nova questão');
    await e.fill('textarea[name=prompt]', 'Enunciado incompleto?');
    await e.click('text=Salvar e enviar para revisão');
    await e.waitForSelector('[role=alert]'); await shot(e, '05-erro-validacao');
    assert.ok((await e.locator('[role=alert]').innerText()).length > 5);
    assert.equal(one(s, "SELECT COUNT(*) n FROM cms_revisions WHERE status='in_review' AND data LIKE '%incompleto%'").n, 0);
  });

  it('texto com HTML/script é mostrado como texto e nunca executa', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const evil = '<img src=x onerror="window.__pwn=1"> <script>window.__pwn=2</script>';
    const lessonId = one(s, 'SELECT id FROM lessons ORDER BY id LIMIT 1').id;
    const editorId = one(s, "SELECT id FROM users WHERE email='editor@t.com'").id;
    const rid = Number(s.db.prepare("INSERT INTO cms_revisions (entity_type, entity_id, status, data, author_id) VALUES ('question', NULL, 'draft', ?, ?)")
      .run(JSON.stringify({ lessonId, prompt: evil, options: [evil, 'b', 'c', 'd'], correct: 0, explanation: evil, difficulty: 'facil', source: 'x', origin: 'authorial', bankId: null, year: null, referenceIds: [] }), editorId).lastInsertRowid);
    const e = await page(); await login(e, 'editor'); await e.waitForSelector('text=Precisa de atenção');
    await e.goto(`${s.baseUrl}/admin/revisoes/${rid}`);
    await e.waitForSelector('.prompt');
    assert.equal(await e.locator('.prompt').innerText(), evil);
    assert.equal(await e.evaluate('window.__pwn'), undefined);
    assert.equal(await e.locator('.panel img, .panel script').count(), 0);
  });

  it('conta com senha temporária é forçada a trocá-la antes de qualquer tela', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const admin = new Client(s.baseUrl);
    assert.equal((await admin.post('/api/auth/login', { email: 'admin@t.com', password: PASS })).status, 200);
    const made = await admin.post('/api/admin/users', { name: 'Nova Pessoa', email: 'nova@t.com', role: 'reviewer' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const temp = made.body.temporaryPassword as string;
    const p = await page(); await login(p, 'nova', temp);
    await p.waitForSelector('text=Defina sua senha'); await shot(p, '06-troca-senha');
    assert.equal(await p.locator('text=Precisa de atenção').count(), 0);
    await p.fill('input[name=current]', temp); await p.fill('input[name=new]', 'outra-senha-forte-9'); await p.fill('input[name=again]', 'diferente-123456');
    await p.click('button[type=submit]'); await p.waitForSelector('text=confirmação não é igual');
    await p.fill('input[name=again]', 'outra-senha-forte-9'); await p.click('button[type=submit]');
    await p.waitForSelector('text=Precisa de atenção');
    assert.deepEqual(p.errors, []);
  });

  it('senha errada mostra erro; estudante e anônimo não entram no painel', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await page(); await login(p, 'editor', 'senha-errada-000');
    await p.waitForSelector('[role=alert]'); assert.match(await p.locator('[role=alert]').innerText(), /incorretos/);
    const st = await page(); await login(st, 'student');
    await st.waitForSelector('text=Sem acesso'); await shot(st, '07-sem-acesso');
    assert.equal(await st.locator('text=Revisões').count(), 0);
    const r = await (await browser.newContext()).request.get(`${s.baseUrl}/api/admin/revisions`);
    assert.equal(r.status(), 401);
  });

  it('no celular o painel não rola na horizontal', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
    const p = await ctx.newPage(); await login(p, 'admin');
    await p.waitForSelector('text=Precisa de atenção'); await shot(p, '08-mobile');
    assert.equal(await p.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
    await p.goto(`${s.baseUrl}/admin/questoes/nova`); await p.waitForSelector('textarea[name=prompt]');
    assert.equal(await p.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
  });
});
