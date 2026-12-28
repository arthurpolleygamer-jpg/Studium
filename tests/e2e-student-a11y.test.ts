/** E2E (Chromium): app do estudante, etapa 7.6 (acessibilidade). Pula sem Playwright/Chromium. */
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
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const PASS = 'senha-forte-123'; const NOW = new Date('2026-12-20T15:00:00Z');
const MOBILE = { width: 390, height: 844 }; const DESKTOP = { width: 1200, height: 900 };

describe('app do estudante: acessibilidade (E2E)', { timeout: 180_000 }, () => {
  let now = NOW; let s: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out }, () => now);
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
    assert.equal((await c.post('/api/auth/register', { name: 'Ada Acesso', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
    return c;
  }
  /** Regras WCAG 2.x A/AA + boas práticas do axe. Devolve texto legível para o erro. */
  async function audit(p: any, where: string): Promise<string[]> {
    await p.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))"); // as cores só valem depois do esmaecer
    await p.evaluate(AXE);
    const r = await p.evaluate(`axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] }).then(r => r.violations.map(v => v.id + ' [' + v.impact + '] ' + v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.any[0]?.message ?? n.all[0]?.message ?? n.none[0]?.message ?? '')).join(' | ')))`) as string[];
    return r.map((x) => `${where}: ${x}`);
  }

  it('axe: nenhuma violação em nenhuma tela do estudante, no celular e no desktop', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('ada@t.com'); const lesson = (await c.get('/api/trail')).body.next.lessonId as number; const found: string[] = [];
    const uid = (s.db.prepare("SELECT id FROM users WHERE email = 'ada@t.com'").get() as { id: number }).id;
    const qid = (s.db.prepare("SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.status = 'published' AND l.status = 'published' ORDER BY q.id LIMIT 1 OFFSET 6").get() as { id: number }).id;
    s.db.prepare("INSERT INTO review_items (user_id, question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on) VALUES (?, ?, 2, 1, '2026-12-20', 1, 1, '2026-12-19')").run(uid, qid);
    s.db.prepare("INSERT INTO study_days (user_id, day, answers) VALUES (?, '2026-12-18', 4)").run(uid);
    for (const vp of [MOBILE, DESKTOP]) {
      const tag = vp === MOBILE ? 'cel' : 'desk'; const p = await page(vp);
      await p.goto(`${s.baseUrl}/`); await p.waitForSelector('h1'); found.push(...await audit(p, `${tag} boas-vindas`));
      await p.click('button:has-text("Começar")'); await p.waitForSelector('input[name=name]'); found.push(...await audit(p, `${tag} cadastro`));
      const email = `novo-${tag}@t.com`; await p.fill('input[name=name]', 'Novo'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
      await p.waitForSelector('h1:has-text("Qual é o seu objetivo?")'); found.push(...await audit(p, `${tag} objetivo`));
      await p.check('input[name=goal][value=enem]'); await p.click('button:has-text("Continuar")'); await p.waitForSelector('h1:has-text("Quando")'); found.push(...await audit(p, `${tag} data`));
      await p.context().clearCookies(); await login(p, 'ada@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
      for (const [path, ready] of [['/hoje', '.week'], ['/trilha', '.detail'], ['/disciplina/matematica', '.topics'], ['/revisar', '.review-card'], ['/perfil', '.level'], ['/perfil/estatisticas', '.chart'], ['/perfil/configuracoes', 'select'], ['/perfil/excluir-conta', 'form'], ['/perfil/plano', '.feats'], ['/perfil/sobre-ia', 'h1'], ['/nada', 'h1'], [`/licao/${lesson}`, 'h1.display'], [`/licao/${lesson}/resumo`, 'h1.title'], [`/licao/${lesson}/questoes`, '.q-prompt']] as const) {
        await p.goto(s.baseUrl + path); await p.waitForSelector(ready); found.push(...await audit(p, `${tag} ${path}`));
      }
      await p.locator('.opt').first().click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); found.push(...await audit(p, `${tag} correção`));
      assert.deepEqual(p.errors, []);
    }
    assert.deepEqual(found, []);
  });

  const focused = async (p: any): Promise<string> => p.evaluate("(() => { const e = document.activeElement; return e.tagName.toLowerCase() + ':' + (e.getAttribute('aria-label') || e.innerText || e.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 80); })()");
  /** Anda com Tab até o elemento em foco casar; falha se não for alcançável pelo teclado. */
  async function tabTo(p: any, re: RegExp, key = 'Tab') {
    for (let i = 0; i < 40; i++) { if (re.test(await focused(p))) return; await p.keyboard.press(key); }
    assert.fail(`não alcançável pelo teclado: ${re} (parou em ${await focused(p)})`);
  }
  const visibleFocus = async (p: any) => p.evaluate("(() => { const c = getComputedStyle(document.activeElement); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2; })()");
  const row = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any;

  it('jornada completa só com o teclado: cadastro → objetivo → lição com 1 erro → resultado → revisão no dia seguinte', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const p = await page(); const k = p.keyboard;
    await p.goto(`${s.baseUrl}/`); await p.waitForSelector('h1'); await tabTo(p, /^button:Começar$/); assert.ok(await visibleFocus(p)); await k.press('Enter');
    await p.waitForSelector('input[name=name]'); assert.equal(await p.title(), 'Criar conta · STUDIUM'); assert.match(await focused(p), /^main:/);
    await tabTo(p, /^input:name$/); await k.type('Teca Teclado'); await tabTo(p, /^input:email$/); await k.type('teca@t.com'); await tabTo(p, /^input:password$/); await k.type(PASS); await k.press('Enter');
    await p.waitForSelector('h1:has-text("Qual é o seu objetivo?")'); assert.equal(await p.title(), 'Seu objetivo · STUDIUM');
    await tabTo(p, /^input:goal$/); await k.press('Space'); assert.equal(await p.locator('input[name=goal]:checked').getAttribute('value'), 'enem');
    await tabTo(p, /^button:Continuar$/); await k.press('Enter'); await p.waitForSelector('h1:has-text("Quando")'); assert.match(await focused(p), /^h1:Quando é a sua prova/);
    await tabTo(p, /^button:Pular$/); await k.press('Enter'); await p.waitForSelector('h1:has-text("Hoje")'); assert.equal(await p.title(), 'Hoje · STUDIUM'); assert.match(await focused(p), /^main:/);

    await tabTo(p, /^a:Começar$/); await k.press('Enter'); await p.waitForSelector('h1.display'); assert.equal(await p.title(), 'Lição · STUDIUM');
    await tabTo(p, /^a:Iniciar lição$/); await k.press('Enter'); await p.waitForSelector('.q-prompt'); assert.equal(await p.title(), 'Questões · STUDIUM');
    const uid = row("SELECT id FROM users WHERE email = 'teca@t.com'").id as number; const total = Number(await p.locator('[role=progressbar]').getAttribute('aria-valuemax')); let wrong = 0;
    for (let i = 0; i < total; i++) {
      const prompt = await p.locator('.q-prompt').innerText(); assert.match(await focused(p), /^h1:/, `questão ${i + 1}: o foco vai para o enunciado`);
      const qid = Number(await p.locator('.opt').first().getAttribute('data-q')); assert.equal(row('SELECT prompt FROM questions WHERE id = ?', qid).prompt, prompt);
      const opts = s.db.prepare('SELECT is_correct c FROM question_options WHERE question_id = ? ORDER BY position').all(qid) as { c: number }[];
      const pick = opts.findIndex((o) => (i === 0 ? o.c === 0 : o.c === 1)); if (i === 0) wrong = qid;
      for (let j = 0; j <= pick; j++) await k.press('Tab'); await k.press('Space'); assert.equal(await p.locator('.opt').nth(pick).getAttribute('aria-pressed'), 'true');
      await tabTo(p, /^button:Verificar$/); await k.press('Enter'); await p.waitForSelector('.sheet'); assert.match(await focused(p), i === 0 ? /^div:Quase\. Veja o porquê/ : /^div:Correto!/);
      await k.press('Tab'); assert.ok(await visibleFocus(p)); await k.press('Enter');
    }
    await p.waitForSelector('.result'); assert.match(await focused(p), /^h1:Bom trabalho, Teca/); assert.match(await text(p), new RegExp(`${total - 1}/${total}`));
    await tabTo(p, /^a:Continuar$/); await k.press('Enter'); await p.waitForSelector('[aria-label="Sequência: 1 dia"]');
    assert.equal(await p.locator('section[aria-label=Revisões]').count(), 0, 'a questão errada só volta amanhã');

    now = new Date('2026-12-21T15:00:00Z'); await p.reload(); await p.waitForSelector('section[aria-label=Revisões]'); assert.match(await text(p), /1 questão pronta para revisar/);
    await tabTo(p, /^a:Revisar$/); await tabTo(p, /^a:Pular para o conteúdo$/, 'Shift+Tab'); await k.press('Enter'); assert.match(await focused(p), /^main:/, 'o atalho pula o menu');
    await tabTo(p, /^a:Revisar$/); await k.press('Enter'); await p.waitForSelector('.review-card'); assert.equal(Number(await p.locator('.opt').first().getAttribute('data-q')), wrong, 'volta exatamente a que errou');
    const ok = (s.db.prepare('SELECT is_correct c FROM question_options WHERE question_id = ? ORDER BY position').all(wrong) as { c: number }[]).findIndex((o) => o.c === 1);
    for (let j = 0; j <= ok; j++) await k.press('Tab'); await k.press('Space'); await tabTo(p, /^button:Verificar$/); await k.press('Enter'); await p.waitForSelector('.sheet'); assert.match(await focused(p), /^div:Correto!/);
    await k.press('Tab'); await k.press('Enter'); await p.waitForSelector('[aria-label="Revisão concluída"]'); assert.match(await focused(p), /^section:Revisão concluída/);
    await tabTo(p, /^a:Voltar para Hoje$/); await k.press('Enter'); await p.waitForSelector('[aria-label="Sequência: 2 dias"]'); assert.equal(await p.locator('.badge').count(), 0);
    // o que a tela disse está no banco
    assert.deepEqual({ ...row('SELECT correct_count c, total t, passed p FROM attempts WHERE kind = \'lesson\' AND user_id = ?', uid) }, { c: total - 1, t: total, p: 1 });
    assert.equal(row('SELECT COUNT(*) n FROM answer_events WHERE source = \'review\' AND user_id = ? AND question_id = ? AND is_correct = 1', uid, wrong).n, 1); assert.equal(row('SELECT COUNT(*) n FROM study_days WHERE user_id = ?', uid).n, 2);
    now = NOW; assert.deepEqual(p.errors, []);
  });

  it('abas: setas, Home e End trocam e levam o foco; só a aba ativa entra na ordem do Tab', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const c = await student('abas@t.com'); const names = (await c.get('/api/trail')).body.subjects.map((x: any) => x.name) as string[]; assert.ok(names.length >= 2);
    const p = await page(); await login(p, 'abas@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/trilha`); await p.waitForSelector('.detail');
    assert.equal(await p.locator('[role=tab][tabindex="0"]').count(), 1); await p.locator('[role=tab][aria-selected=true]').focus();
    const press = async (key: string, name: string) => { await p.keyboard.press(key); assert.equal(await focused(p), `button:${name}`); assert.equal(await p.locator('[role=tab][aria-selected=true]').innerText(), name); };
    await press('Home', names[0]!); await press('ArrowRight', names[1]!); await press('ArrowLeft', names[0]!); await press('ArrowLeft', names.at(-1)!); await press('ArrowRight', names[0]!); await press('End', names.at(-1)!);
    assert.equal(await p.locator('[role=tabpanel]').getAttribute('aria-labelledby'), await p.locator('[role=tab][aria-selected=true]').getAttribute('id'));
  });

  it('trocar de tela: título, foco no conteúdo e rolagem no topo', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; await student('foco@t.com'); const p = await page({ width: 390, height: 400 }); await login(p, 'foco@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    // "Como usamos IA" abre já com conteúdo longo (sem "Carregando", que zeraria a rolagem por conta própria)
    await p.click('nav a:has-text("Perfil")'); await p.waitForSelector('.level'); await p.evaluate('window.scrollTo(0, 9999)'); assert.ok((await p.evaluate('window.scrollY')) > 50);
    await p.click('a:has-text("Como usamos IA")'); await p.waitForSelector('h1:has-text("Como usamos IA")'); assert.equal(await p.evaluate('window.scrollY'), 0); assert.match(await focused(p), /^main:/);
    for (const [path, title] of [['/perfil/plano', 'Seu plano'], ['/perfil/configuracoes', 'Configurações'], ['/xyz', 'Página não encontrada']]) { await p.goto(s.baseUrl + path); await p.waitForSelector('h1'); assert.equal(await p.title(), `${title} · STUDIUM`); }
  });

  it('tela de 320 px (equivale a zoom de 400%): nada exige rolagem lateral', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const c = await student('mini@t.com'); const lesson = (await c.get('/api/trail')).body.next.lessonId; const p = await page({ width: 320, height: 640 });
    await p.goto(`${s.baseUrl}/`); await p.waitForSelector('h1'); await noHScroll(p); await login(p, 'mini@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    const bad: string[] = [];
    for (const path of ['/hoje', '/trilha', '/disciplina/matematica', '/revisar', '/perfil', '/perfil/estatisticas', '/perfil/configuracoes', '/perfil/excluir-conta', '/perfil/plano', '/perfil/sobre-ia', `/licao/${lesson}`, `/licao/${lesson}/questoes`]) {
      await p.goto(s.baseUrl + path); await p.waitForSelector('h1'); await p.waitForLoadState('networkidle');
      const w = await p.evaluate('Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll(\'main\')].map(m => Math.round(m.offsetLeft + m.scrollWidth)))'); if (w > 320) bad.push(`${path}: ${w}px`); await shot(p, `320${path.replace(/\W+/g, '-')}`);
    }
    assert.deepEqual(bad, []);
  });
});
