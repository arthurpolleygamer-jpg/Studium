/** E2E (Chromium): app do estudante, etapa 7.2 (lição, questões e resultado). Pula sem Playwright/Chromium. */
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

describe('app do estudante: lição, questões e resultado (E2E)', { timeout: 180_000 }, () => {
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
    assert.equal((await c.post('/api/auth/register', { name: 'Lia Lição', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
    return c;
  }
  const dbq = (sql: string, ...a: any[]) => s.db.prepare(sql).all(...a) as any[];
  /** Gabarito e explicação direto do banco (independente da tela). */
  const key = (qid: number) => ({
    correct: dbq('SELECT position FROM question_options WHERE question_id = ? AND is_correct = 1', qid)[0].position as number,
    explanation: dbq('SELECT explanation FROM questions WHERE id = ?', qid)[0].explanation as string,
  });
  async function openLesson(p: any, email: string) {
    await login(p, email); await p.waitForSelector('h1:has-text("Hoje")'); await p.click('a:has-text("Começar")'); await p.waitForSelector('h1.display');
  }
  const pickOption = async (p: any, position: number) => p.locator('.opt').nth(position).click();

  it('fluxo completo: Hoje → lição → questões (erro e acerto) → resultado; XP, aproveitamento e revisão batem com o servidor', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('lia@t.com'); const trail = (await c.get('/api/trail')).body; const nx = trail.next;
    const lesson = trail.subjects.flatMap((x: any) => x.topics).flatMap((x: any) => x.lessons).find((l: any) => l.id === nx.lessonId);
    const p = await page(); await openLesson(p, 'lia@t.com');
    assert.equal(new URL(p.url()).pathname, `/licao/${nx.lessonId}`); assert.equal(await p.locator('h1.display').innerText(), nx.lessonTitle);
    const intro = await text(p); assert.match(intro, new RegExp(`${lesson.questionCount} questões`)); assert.match(intro, new RegExp(`\\+${lesson.xpReward} XP`)); assert.equal(await p.locator('nav').count(), 0, 'lição em tela cheia');
    await shot(p, '60-licao-intro');

    // resumo: vem do CMS e é só texto (HTML não é interpretado)
    const blockLesson = nx.lessonId;
    s.db.prepare("INSERT INTO lesson_blocks (lesson_id, position, kind, body) VALUES (?, 90, 'text', ?)").run(blockLesson, 'Texto seguro.\n\n<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>');
    await p.click('a:has-text("Ler resumo antes")'); await p.waitForSelector('.md p');
    assert.match(await text(p), /<img src=x onerror=/); assert.equal(await p.locator('.block img').count(), 0); assert.equal(await p.evaluate('window.__xss === undefined'), true);
    await shot(p, '61-resumo'); await p.click('a:has-text("Iniciar lição")'); await p.waitForSelector('.q-prompt');

    const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body; // a mesma tentativa aberta (idempotente)
    const qs = att.questions; assert.equal(qs.length, lesson.questionCount);
    assert.doesNotMatch(await text(p), new RegExp(key(qs[0].id).explanation.slice(0, 30)), 'a explicação não aparece antes de responder');
    let wrongCount = 0;
    for (let i = 0; i < qs.length; i++) {
      assert.equal(await p.locator('.q-prompt').innerText(), qs[i].prompt); assert.match(await text(p), new RegExp(`${i + 1}/${qs.length}`));
      assert.equal(await p.locator('button:has-text("Verificar")').isDisabled(), true, 'sem escolha, Verificar fica desativado');
      const k = key(qs[i].id); const wrongPos = qs[i].options.map((o: any) => o.position).find((x: number) => x !== k.correct);
      const pos = i === 0 ? wrongPos : k.correct; if (i === 0) wrongCount++;
      await pickOption(p, qs[i].options.findIndex((o: any) => o.position === pos));
      assert.equal(await p.locator('.opt.on').count(), 1); assert.equal(await p.locator('button:has-text("Verificar")').isDisabled(), false);
      await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
      const sheet = await p.locator('.sheet').innerText(); assert.ok(sheet.includes(k.explanation), 'explicação do servidor');
      assert.match(sheet, i === 0 ? /Quase\. Veja o porquê/ : /Correto!/);
      assert.equal(await p.locator('.opt.correct').count(), 1); assert.equal(await p.locator('.opt.wrong').count(), i === 0 ? 1 : 0);
      assert.equal(await p.locator('.opt.correct').getAttribute('data-q'), String(qs[i].id));
      assert.equal(await p.locator('.opt:not(:disabled)').count(), 0, 'depois de verificar não dá para trocar');
      if (i === 0) await shot(p, '62-questao-errada'); if (i === 1) await shot(p, '63-questao-certa');
      await p.click(i === qs.length - 1 ? 'button:has-text("Ver resultado")' : '.sheet-btn');
    }
    await p.waitForSelector('.result');
    const r = await text(p); const correct = qs.length - wrongCount; const pct = Math.round((correct / qs.length) * 100);
    const xpApi = (await c.get('/api/me/xp')).body.xp.totalXp;
    assert.match(r, new RegExp(`${correct}/${qs.length} Acertos`)); assert.match(r, new RegExp(`${pct}% Aproveitamento`)); assert.match(r, new RegExp(`\\+${xpApi} XP ganho`));
    assert.match(r, pct >= 70 ? /Lição concluída/i : /Quase lá/i);
    assert.match(r, /1 questão errada entrou na revisão/); assert.equal(await p.locator('.gold-star').count(), 1);
    const row = dbq('SELECT correct_count, total, passed FROM attempts WHERE id = ?', att.attemptId)[0];
    assert.deepEqual([row.correct_count, row.total, row.passed], [correct, qs.length, pct >= 70 ? 1 : 0]);
    assert.equal(dbq('SELECT COUNT(*) n FROM answers WHERE attempt_id = ?', att.attemptId)[0].n, qs.length);
    await shot(p, '64-resultado'); await noHScroll(p);
    await p.click('a:has-text("Continuar")'); await p.waitForSelector('h1:has-text("Hoje")');
    assert.deepEqual(p.errors, []);
  });

  it('sair no meio e voltar retoma na primeira questão sem resposta, sem registrar de novo', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('mia@t.com'); const nx = (await c.get('/api/trail')).body.next;
    const p = await page(); await openLesson(p, 'mia@t.com'); await p.click('a:has-text("Iniciar lição")'); await p.waitForSelector('.q-prompt');
    const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body; const k0 = key(att.questions[0].id);
    await pickOption(p, att.questions[0].options.findIndex((o: any) => o.position === k0.correct)); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
    await p.click('a[aria-label^="Sair da lição"]'); await p.waitForSelector('h1:has-text("Trilha")');
    await p.goto(`${s.baseUrl}/licao/${nx.lessonId}/questoes`); await p.waitForSelector('.q-prompt');
    assert.equal(await p.locator('.q-prompt').innerText(), att.questions[1].prompt); assert.match(await text(p), new RegExp(`2/${att.questions.length}`));
    assert.equal(await p.locator('[role=progressbar]').getAttribute('aria-valuenow'), '1');
    assert.equal(dbq('SELECT COUNT(*) n FROM answers WHERE attempt_id = ?', att.attemptId)[0].n, 1);
    assert.deepEqual(p.errors, []);
  });

  it('reprovar mostra tom acolhedor, não dá estrela e "Tentar de novo" abre nova tentativa na questão 1', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('nina@t.com'); const nx = (await c.get('/api/trail')).body.next;
    const p = await page(); await openLesson(p, 'nina@t.com'); await p.click('a:has-text("Iniciar lição")'); await p.waitForSelector('.q-prompt');
    const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body;
    for (let i = 0; i < att.questions.length; i++) {
      const k = key(att.questions[i].id); const w = att.questions[i].options.findIndex((o: any) => o.position !== k.correct);
      await pickOption(p, w); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
      await p.click(i === att.questions.length - 1 ? 'button:has-text("Ver resultado")' : '.sheet-btn');
    }
    await p.waitForSelector('.result'); const r = await text(p);
    assert.match(r, /Quase lá/i); assert.match(r, /Ainda não foi desta vez/); assert.match(r, /o mínimo é 70%/); assert.doesNotMatch(r, /Lição concluída|Estrela acesa/i);
    assert.equal(await p.locator('a:has-text("Continuar")').count(), 0); assert.equal(await p.locator('.gold-star').count(), 0, 'sem estrela dourada quando não passou'); await shot(p, '65-reprovado');
    await p.click('button:has-text("Tentar de novo")'); await p.waitForSelector('.q-prompt');
    assert.equal(await p.locator('.q-prompt').innerText(), att.questions[0].prompt); assert.match(await text(p), new RegExp(`1/${att.questions.length}`));
    assert.equal(dbq('SELECT COUNT(*) n FROM attempts WHERE user_id = (SELECT id FROM users WHERE email = ?)', 'nina@t.com')[0].n, 2);
  });

  it('lição bloqueada ou inexistente: explica, não deixa começar e não quebra', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('rui@t.com'); const lessons = (await c.get('/api/trail')).body.subjects.flatMap((x: any) => x.topics).flatMap((x: any) => x.lessons);
    const locked = lessons.find((l: any) => l.status === 'locked');
    const p = await page(); await login(p, 'rui@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.goto(`${s.baseUrl}/licao/${locked.id}`); await p.waitForSelector('h1.display');
    assert.match(await text(p), /Bloqueada/); assert.match(await text(p), /Conclua as lições anteriores/); assert.equal(await p.locator('a:has-text("Iniciar lição")').count(), 0);
    await p.goto(`${s.baseUrl}/licao/${locked.id}/questoes`); await p.waitForSelector('[role=alert]'); assert.match(await text(p), /Conclua as lições anteriores/);
    assert.equal(dbq('SELECT COUNT(*) n FROM attempts WHERE lesson_id = ?', locked.id)[0].n, 0, 'nada foi criado');
    await p.goto(`${s.baseUrl}/licao/999999`); await p.waitForSelector('h1:has-text("Lição não encontrada")');
    await p.goto(`${s.baseUrl}/licao/abc`); await p.waitForSelector('h1:has-text("Página não encontrada")');
  });

  it('a Trilha leva às lições: botão do painel e itens da lista', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('tom@t.com'); const nx = (await c.get('/api/trail')).body.next;
    const p = await page(DESKTOP); await login(p, 'tom@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/trilha`);
    await p.waitForSelector('.detail'); assert.equal(await p.locator('.detail a.btn-primary').getAttribute('href'), `/licao/${nx.lessonId}`);
    assert.equal(await p.locator('.lesson.locked a').count(), 0, 'lição bloqueada não é link');
    await p.click(`.lesson a:has-text("${nx.lessonTitle}")`); await p.waitForSelector('h1.display'); assert.equal(await p.locator('h1.display').innerText(), nx.lessonTitle);
    await shot(p, '66-licao-desktop');
  });
});
