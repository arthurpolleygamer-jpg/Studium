/** E2E (Chromium): autoria de simulado pelo painel — escolher/ordenar questões, enviar, aprovar, publicar. Pula sem Playwright. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { moveItem } from '../src/web/admin/pages/exam-form';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const all = (s: TestServer, sql: string, ...a: any[]) => (s.db.prepare(sql).all(...a) as any[]).map((r) => ({ ...r }));
const PASS = 'senha-forte-123';

describe('moveItem', () => {
  it('troca vizinhos e ignora limites', () => {
    assert.deepEqual(moveItem([1, 2, 3], 1, -1), [2, 1, 3]);
    assert.deepEqual(moveItem([1, 2, 3], 1, 1), [1, 3, 2]);
    assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
    assert.deepEqual(moveItem([1, 2, 3], 2, 1), [1, 2, 3]);
    const a = [1, 2]; moveItem(a, 0, 1); assert.deepEqual(a, [1, 2], 'não muta a entrada');
  });
});

describe('painel: simulados (E2E)', { timeout: 150_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out });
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
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 401/.test(m.text())) p.errors.push(m.text()); });
    await p.goto(`${s.baseUrl}/admin`);
    await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
    await p.waitForSelector('nav'); return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }

  it('editor monta, reordena e envia; revisor aprova; admin publica; ordem final confere', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const qs = all(s, "SELECT id, prompt FROM questions WHERE status='published' ORDER BY id LIMIT 3");
    const ed = await as('editor'); await ed.goto(`${s.baseUrl}/admin/simulados/novo`);
    await ed.fill('input[name=title]', 'Simulado E2E'); await ed.fill('textarea[name=description]', 'Montado pelo painel');
    await ed.fill('input[name=duration]', '45');
    for (const q of qs) {
      await ed.fill('input[name=search]', q.prompt.slice(0, 30)); await ed.click('button:has-text("Buscar")');
      await ed.waitForSelector('.exam-results button:not([disabled])');
      await ed.locator('.exam-results li', { hasText: q.prompt.slice(0, 20) }).first().locator('button').click();
    }
    assert.equal(await ed.locator('.exam-list li').count(), 3);
    await ed.locator('.exam-list li').nth(2).locator('button:has-text("Subir")').click();      // [q0,q2,q1]
    await ed.locator('.exam-list li').nth(0).locator('button:has-text("Remover")').click();    // [q2,q1]
    await ed.locator('.exam-list li').nth(0).locator('button:has-text("Descer")').click();     // [q1,q2]
    await shot(ed, '20-simulado-editor');
    await ed.click('button:has-text("Salvar e enviar para revisão")'); await ed.waitForSelector('text=Em revisão');
    await shot(ed, '21-simulado-revisao');
    const rid = one(s, "SELECT id FROM cms_revisions WHERE entity_type='exam'").id;
    const rv = await as('reviewer'); await rv.goto(`${s.baseUrl}/admin/revisoes/${rid}`);
    await rv.click('button:has-text("Aprovar")'); await rv.waitForSelector('text=Aprovado.');
    const ad = await as('admin'); await ad.goto(`${s.baseUrl}/admin/revisoes/${rid}`);
    ad.on('dialog', (d: any) => void d.accept());
    await ad.click('button:has-text("Publicar")'); await ad.waitForSelector('text=Publicado.');
    const ex = one(s, 'SELECT * FROM exams');
    assert.deepEqual([ex.title, ex.duration_minutes, ex.status], ['Simulado E2E', 45, 'published']);
    assert.deepEqual(all(s, 'SELECT question_id q FROM exam_questions ORDER BY position').map((r) => r.q), [qs[1]!.id, qs[2]!.id]);
    await ad.goto(`${s.baseUrl}/admin/conteudo?entityType=exam`); await ad.waitForSelector('td:has-text("Simulado E2E")');
    await shot(ad, '22-simulados-lista');
    await ad.click('button:has-text("Arquivar")'); await ad.waitForSelector('text=Arquivado');
    assert.equal(one(s, 'SELECT status FROM exams').status, 'archived');
    for (const p of [ed, rv, ad]) assert.deepEqual(p.errors, []);
  });
});
