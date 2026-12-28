/** E2E (Chromium): tela "Indicadores de uso". Pula sem Playwright/Chromium. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, tempDir, type TestServer, insertAnswer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const PASS = 'senha-forte-123'; const NOW = new Date('2026-12-20T15:00:00Z');

describe('painel: indicadores de uso (E2E)', { timeout: 120_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out }, () => NOW);
    for (const r of ['editor', 'admin'] as Role[]) {
      assert.equal((await new Client(s.baseUrl).post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
  });
  after(async () => { await browser?.close(); await s?.close(); if (out) fs.rmSync(out, { recursive: true, force: true }); });
  async function as(who: string): Promise<any> {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'pt-BR' });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 401|status of 403/.test(m.text())) p.errors.push(m.text()); });
    await p.goto(`${s.baseUrl}/admin`);
    await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
    await p.waitForSelector('nav'); return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }

  it('sem atividade mostra "Sem dados"; com 12 estudantes mostra os números; editor não vê o menu', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const ed = await as('editor');
    assert.equal(await ed.locator('nav >> text=Indicadores de uso').count(), 0);
    await ed.goto(`${s.baseUrl}/admin/indicadores`); await ed.waitForSelector('text=Sem permissão');

    const ad = await as('admin'); await ad.goto(`${s.baseUrl}/admin/indicadores`); await ad.waitForSelector('h1:has-text("Indicadores de uso")');
    assert.ok((await ad.locator('[data-testid="metric-Hoje (DAU)"]').innerText()).includes('Sem dados'));
    await shot(ad, '30-indicadores-vazio');

    const q = s.db.prepare('SELECT q.id, l.topic_id t FROM questions q JOIN lessons l ON l.id=q.lesson_id LIMIT 1').get() as any;
    let seq = 0;
    for (let i = 0; i < 12; i++) {
      const uid = Number(s.db.prepare("INSERT INTO users (email, name, password_hash, role, created_at) VALUES (?, ?, 'x', 'student', '2026-11-29T12:00:00Z')").run(`a${i}@x.com`, `A${i}`).lastInsertRowid);
      const days = i < 3 ? ['2026-12-01', '2026-12-02', '2026-12-20'] : i < 6 ? ['2026-12-01', '2026-12-02'] : ['2026-12-01'];
      for (const d of days) insertAnswer(s.db, { userId: uid, questionId: q.id, correct: true, day: d });
    }
    await ad.reload(); await ad.waitForSelector('h1:has-text("Indicadores de uso")');
    const txt = async (n: string) => (await ad.locator(`[data-testid="metric-${n}"]`).innerText()).replace(/\s+/g, ' ');
    assert.match(await txt('Hoje (DAU)'), /3/); assert.match(await txt('30 dias (MAU)'), /12/);
    assert.match(await txt('Retenção D1'), /50%.*12 estudantes/);   // 6 de 12 voltaram no dia seguinte
    assert.match(await txt('Abandono (14 dias)'), /75%.*12 estudantes/);  // 9 de 12 sem resposta nos últimos 14 dias
    await shot(ad, '31-indicadores');
    assert.deepEqual(ad.errors, []);
  });
});
