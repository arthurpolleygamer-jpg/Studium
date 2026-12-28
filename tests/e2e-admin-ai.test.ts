/** E2E (Chromium): geração com IA (modelo de teste "real"), revisão com confirmação, fontes legais. Pula sem Playwright. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import type { LlmProvider } from '../src/server/modules/ai/llm';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const PASS = 'senha-forte-123';
const llm: LlmProvider = {
  name: 'scripted', model: 's1', sandbox: false,
  async generate() { return { text: JSON.stringify({ questions: [{ prompt: 'Quanto é a metade de dez?', options: ['três', 'quatro', 'cinco', 'seis'], correct: 2, explanation: 'Dividindo dez por dois, obtemos cinco.' }] }), inputTokens: 10, outputTokens: 10 }; },
};

describe('painel: IA e fontes legais (E2E)', { timeout: 150_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out }, undefined, { llm });
    for (const r of ['editor', 'reviewer', 'admin'] as Role[]) {
      assert.equal((await new Client(s.baseUrl).post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
  });
  after(async () => { await browser?.close(); await s?.close(); if (out) fs.rmSync(out, { recursive: true, force: true }); });
  async function as(who: string): Promise<any> {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'pt-BR' });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 40[13]/.test(m.text())) p.errors.push(m.text()); });
    await p.goto(`${s.baseUrl}/admin`);
    await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
    await p.waitForSelector('nav'); return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }

  it('editor gera → revisor só aprova após marcar a confirmação → admin publica; a questão fica marcada como IA', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const ed = await as('editor'); await ed.goto(`${s.baseUrl}/admin/ia`); await ed.waitForSelector('h1:has-text("Gerar rascunhos com IA")');
    const lessonId = one(s, "SELECT id FROM lessons WHERE status='published' ORDER BY id LIMIT 1").id;
    await ed.selectOption('select[name=lessonId]', String(lessonId)); await ed.fill('input[name=count]', '1');
    await shot(ed, '40-ia-form');
    await ed.click('button:has-text("Gerar rascunhos")'); await ed.waitForSelector('[data-testid=ai-result]');
    await shot(ed, '41-ia-resultado');
    const rid = one(s, 'SELECT id FROM cms_revisions WHERE ai_job_id IS NOT NULL').id;
    await ed.goto(`${s.baseUrl}/admin/revisoes/${rid}`); await ed.waitForSelector('text=Gerado com ajuda de IA');
    await ed.click('button:has-text("Enviar para revisão")'); await ed.waitForSelector('text=Enviado para revisão.');

    const rv = await as('reviewer'); await rv.goto(`${s.baseUrl}/admin/revisoes/${rid}`); await rv.waitForSelector('text=Gerado com ajuda de IA');
    assert.equal(await rv.locator('button:has-text("Aprovar")').isDisabled(), true, 'sem confirmar, Aprovar está desligado');
    await shot(rv, '42-ia-revisao');
    await rv.check('input[name=aiRead]'); assert.equal(await rv.locator('button:has-text("Aprovar")').isDisabled(), false);
    await rv.click('button:has-text("Aprovar")'); await rv.waitForSelector('text=Aprovado.');

    const ad = await as('admin'); ad.on('dialog', (d: any) => void d.accept());
    await ad.goto(`${s.baseUrl}/admin/revisoes/${rid}`); await ad.click('button:has-text("Publicar")'); await ad.waitForSelector('text=Publicado.');
    assert.equal(one(s, "SELECT ai_assisted a FROM questions WHERE prompt = 'Quanto é a metade de dez?'").a, 1);
    for (const p of [ed, rv, ad]) assert.deepEqual(p.errors, []);
  });

  it('fontes legais: cadastrar → informar vigência → outra pessoa verifica; revogar derruba o uso e aparece no alerta', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const ed = await as('editor'); await ed.goto(`${s.baseUrl}/admin/fontes-legais`); await ed.waitForSelector('h1:has-text("Fontes legais")');
    await ed.fill('input[name=title]', 'Lei 8.112/1990 (teste)'); await ed.click('button:has-text("Cadastrar")'); await ed.waitForSelector('td:has-text("Lei 8.112/1990 (teste)")');
    await ed.click('tr:has-text("Lei 8.112/1990") button:has-text("Vigência")');
    await ed.fill('input[name=legalKey]', 'lei-8112-1990'); await ed.fill('input[name=consolidatedAt]', new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
    await ed.click('button:has-text("Salvar")'); await ed.waitForSelector('text=Outra pessoa precisa verificar.');
    assert.equal(await ed.locator('tr:has-text("Lei 8.112/1990") button:has-text("Verificar")').count(), 0, 'editor não verifica');
    await shot(ed, '43-fontes-legais');
    const rv = await as('reviewer'); await rv.goto(`${s.baseUrl}/admin/fontes-legais`);
    await rv.click('tr:has-text("Lei 8.112/1990") button:has-text("Verificar")'); await rv.waitForSelector('text=Pode ser usada');
    // alguém publica uma questão que cita a lei; depois a norma é revogada
    const refId = one(s, "SELECT id FROM content_references WHERE title LIKE 'Lei 8.112%'").id;
    const lessonId = one(s, "SELECT id FROM lessons WHERE status='published' ORDER BY id LIMIT 1").id;
    const api = async (who: string) => { const c = new Client(s.baseUrl); await c.post('/api/auth/login', { email: `${who}@t.com`, password: PASS }); return c; };
    const e = await api('editor'); const r = await api('reviewer'); const a = await api('admin');
    const d = await e.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: { lessonId, prompt: 'Pelo art. 5º da Lei 8.112/1990, qual é a regra?', explanation: 'Conforme o texto consolidado.', difficulty: 'medio', source: 'autoral', options: ['um', 'dois', 'três', 'quatro'], correct: 0, referenceIds: [refId] } });
    await e.post(`/api/admin/revisions/${d.body.revision.id}/submit`); await r.post(`/api/admin/revisions/${d.body.revision.id}/approve`);
    assert.equal((await a.post(`/api/admin/revisions/${d.body.revision.id}/publish`)).status, 200);
    const ad = await as('admin'); await ad.goto(`${s.baseUrl}/admin/fontes-legais`); await ad.click('tr:has-text("Lei 8.112/1990") button:has-text("Vigência")');
    await ad.selectOption('select[name=legalStatus]', 'repealed'); await ad.click('button:has-text("Salvar")');
    await ad.waitForSelector('[data-testid=stale]'); assert.ok((await ad.locator('[data-testid=stale]').innerText()).includes('revogada'));
    await shot(ad, '44-fontes-alerta');
    for (const p of [ed, rv, ad]) assert.deepEqual(p.errors, []);
  });
});
