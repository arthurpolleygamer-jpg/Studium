/** E2E (Chromium): app do estudante, etapa 7.3 (revisão). Pula sem Playwright/Chromium. */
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

describe('app do estudante: revisão (E2E)', { timeout: 180_000 }, () => {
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
    assert.equal((await c.post('/api/auth/register', { name: 'Rita Revisão', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
    return { c, uid: (s.db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any).id as number };
  }
  const dbq = (sql: string, ...a: any[]) => s.db.prepare(sql).all(...a) as any[];
  const correctPos = (qid: number) => dbq('SELECT position FROM question_options WHERE question_id = ? AND is_correct = 1', qid)[0].position as number;
  /** Hoje é 2026-12-20 (relógio do servidor de teste). */
  function seed(uid: number, rows: { qid: number; due: string; stab: number }[]) {
    for (const r of rows) s.db.prepare("INSERT INTO review_items (user_id, question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on) VALUES (?, ?, ?, 1, ?, 1, 1, '2026-12-10')").run(uid, r.qid, r.stab, r.due);
  }
  const qids = () => dbq("SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.status = 'published' AND l.status = 'published' ORDER BY q.id").map((r) => r.id as number);

  it('sem pendências: estado vazio acolhedor, sem badge e sem inventar números', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student('vazia@t.com');
    const p = await page(); await login(p, 'vazia@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    assert.equal(await p.locator('.badge').count(), 0);
    await p.click('nav a:has-text("Revisar")'); await p.waitForSelector('h1:has-text("Revisão")');
    assert.match(await text(p), /Nada para revisar agora/); assert.equal(await p.locator('.chip-review').count(), 0); assert.equal(await p.locator('nav a[aria-current=page]').innerText(), 'Revisar');
    await shot(p, '70-revisao-vazia'); assert.deepEqual(p.errors, []);
  });

  it('sessão de revisão: ordem da fila, correção do servidor, próxima data, XP, conclusão e fila vazia depois', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { uid } = await student('rita@t.com'); const ids = qids(); assert.ok(ids.length >= 4);
    // 3 vencidas (ordem esperada: due_date, depois estabilidade, depois id) + 1 futura que NÃO entra
    seed(uid, [{ qid: ids[0]!, due: '2026-12-20', stab: 5 }, { qid: ids[1]!, due: '2026-12-18', stab: 9 }, { qid: ids[2]!, due: '2026-12-20', stab: 2 }, { qid: ids[3]!, due: '2026-12-25', stab: 1 }]);
    const order = [ids[1]!, ids[2]!, ids[0]!];
    const p = await page(); await login(p, 'rita@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.waitForSelector('.badge'); assert.equal(await p.locator('.badge').innerText(), '3');
    await p.click('nav a:has-text("Revisar")'); await p.waitForSelector('.review-card');
    assert.equal(await p.locator('.chip-review').innerText(), '3 hoje'); assert.match(await text(p), /1 de 3/);
    await shot(p, '71-revisao-celular');
    const got: number[] = [];
    for (let i = 0; i < 3; i++) {
      const qid = order[i]!; const prompt = dbq('SELECT prompt FROM questions WHERE id = ?', qid)[0].prompt;
      assert.equal(await p.locator('.q-prompt').innerText(), prompt, `questão ${i + 1} na ordem da fila`); got.push(qid);
      assert.equal(await p.locator('button:has-text("Verificar")').isDisabled(), true);
      const opts = dbq('SELECT position FROM question_options WHERE question_id = ? ORDER BY position', qid).map((r) => r.position as number);
      const k = correctPos(qid); const pos = i === 1 ? opts.find((x) => x !== k)! : k; // a 2ª é errada de propósito
      await p.locator('.opt').nth(opts.indexOf(pos)).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
      const sheet = await p.locator('.sheet').innerText(); const ans = dbq('SELECT * FROM answers a JOIN answer_reviews r ON r.answer_id = a.id WHERE a.user_id = ? AND a.question_id = ?', uid, qid)[0];
      assert.equal(ans.is_correct, i === 1 ? 0 : 1); assert.ok(sheet.includes(dbq('SELECT explanation FROM questions WHERE id = ?', qid)[0].explanation));
      assert.match(sheet, i === 1 ? /Quase\. Veja o porquê/ : /Correto!/);
      assert.match(sheet, ans.interval_after <= 1 ? /volta amanhã/ : new RegExp(`volta em ${ans.interval_after} dias`));
      assert.equal(await p.locator('.opt.correct').count(), 1); assert.equal(await p.locator('.opt:not(:disabled)').count(), 0);
      if (i === 1) await shot(p, '72-revisao-errada');
      await p.click('.sheet-btn');
    }
    await p.waitForSelector('[aria-label="Revisão concluída"]');
    const xp = dbq('SELECT COALESCE(SUM(a.xp_earned),0) x FROM answers a JOIN answer_reviews r ON r.answer_id = a.id WHERE a.user_id = ?', uid)[0].x;
    const body = await text(p); assert.match(body, /2 de 3 corretas/); if (xp > 0) assert.match(body, new RegExp(`\\+${xp} XP`));
    assert.equal(dbq('SELECT COUNT(*) n FROM answers a JOIN answer_reviews r ON r.answer_id = a.id WHERE a.user_id = ?', uid)[0].n, 3); assert.equal(await p.locator('button:has-text("Revisar mais")').count(), 0, 'nada pendente além da sessão');
    await shot(p, '73-revisao-concluida');
    await p.click('nav a:has-text("Revisar")'); await p.reload(); await p.waitForSelector('h1:has-text("Revisão")');
    assert.match(await text(p), /Nada para revisar agora/); assert.equal(await p.locator('.badge').count(), 0, 'a futura (25/12) não aparece');
    await noHScroll(p); assert.deepEqual(p.errors, []);
  });

  it('desktop: revisão cabe ao lado do menu e o badge aparece no item Revisar', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { uid } = await student('duda@t.com'); seed(uid, [{ qid: qids()[0]!, due: '2026-12-19', stab: 3 }]);
    const p = await page(DESKTOP); await login(p, 'duda@t.com'); await p.waitForSelector('.badge');
    assert.match(await p.locator('nav a:has-text("Revisar")').innerText(), /Revisar\s*1/);
    await p.click('nav a:has-text("Revisar")'); await p.waitForSelector('.review-card'); assert.equal(await p.locator('.chip-review').innerText(), '1 hoje');
    await shot(p, '74-revisao-desktop'); await noHScroll(p); assert.deepEqual(p.errors, []);
  });
});
