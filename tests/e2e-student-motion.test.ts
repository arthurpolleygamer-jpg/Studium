/** E2E (Chromium): app do estudante, movimento, estados visuais e fontes. Pula sem Playwright/Chromium. */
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

describe('app do estudante: movimento (E2E)', { timeout: 180_000 }, () => {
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
    const c = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: 'Mov Imento', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 5 })).status, 200); return { c, id: (s.db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any).id as number };
  }
  async function pass(c: Client) {
    const nx = (await c.get('/api/trail')).body.next; const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body;
    for (const q of att.questions) await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: key(q.id) }); await c.post(`/api/attempts/${att.attemptId}/finish`); return att;
  }
  const key = (qid: number) => (s.db.prepare('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1').get(qid) as any).p as number;
  /** Nome e duração (ms) da animação CSS declarada no elemento. */
  const anim = async (p: any, sel: string) => p.evaluate(`(() => { const c = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); return c.animationName + ' ' + Math.round(parseFloat(c.animationDuration) * 1000); })()`) as Promise<string>;
  const home = async (p: any, email: string) => { await login(p, email); await p.waitForSelector('h1:has-text("Hoje")'); };

  it('entre telas: aprofundar desliza para a frente, voltar desliza para trás, abas só esmaecem; o conteúdo termina parado e visível', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; await student('nav@t.com'); const p = await page(); await home(p, 'nav@t.com');
    // sentido do deslize = de onde a tela entra (--dx); a animação roda nos blocos, então vale também para o conteúdo que chega depois
    const from = async () => p.evaluate("(() => { const e = document.querySelector('main > *'); const c = getComputedStyle(e); return [c.animationName, c.getPropertyValue('--dx').trim() || '0px']; })()") as Promise<string[]>;
    await p.click('nav a:has-text("Trilha")'); await p.waitForSelector('.detail'); assert.deepEqual(await from(), ['enter', '0px']);
    await p.click('.detail a.btn-primary'); await p.waitForSelector('h1.display'); assert.deepEqual(await from(), ['enter', '28px']);
    await p.click('a[aria-label=Fechar]'); await p.waitForSelector('.detail'); assert.deepEqual(await from(), ['enter', '-28px']);
    await p.click('nav a:has-text("Perfil")'); await p.click('a:has-text("Seu plano")'); await p.waitForSelector('.feats'); assert.deepEqual(await from(), ['enter', '28px']); await p.goBack(); await p.waitForSelector('.level'); assert.deepEqual(await from(), ['enter', '-28px']);
    await p.evaluate('Promise.all(document.getAnimations().map(a => a.finished)).then(() => 1)'); assert.deepEqual(await p.evaluate("[...document.querySelectorAll('main, main > *')].map(e => getComputedStyle(e)).filter(c => c.opacity !== '1' || c.transform !== 'none').length"), 0, 'tudo termina parado e visível');
    assert.deepEqual(p.errors, []);
  });

  it('resposta: tremor só no erro; no acerto o check se desenha e o XP real flutua; o painel sobe', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c } = await student('resp@t.com'); const nx = (await c.get('/api/trail')).body.next; const p = await page(); await home(p, 'resp@t.com'); await p.goto(`${s.baseUrl}/licao/${nx.lessonId}/questoes`); await p.waitForSelector('.q-prompt');
    const answer = async (right: boolean) => { const q = Number(await p.locator('.opt').first().getAttribute('data-q')); const k = key(q); await p.locator('.opt').nth(right ? k : (k + 1) % 4).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); return q; };
    await answer(false); assert.equal(await anim(p, '.opt.wrong'), 'tremor 240'); assert.equal(await p.locator('.xp-float').count(), 0); assert.equal(await anim(p, '.sheet'), 'rise 420'); await p.click('.sheet-btn');
    const q = await answer(true); assert.equal(await anim(p, '.opt.correct .check path'), 'draw 200'); const xp = (s.db.prepare('SELECT xp_earned x FROM answers WHERE question_id = ? ORDER BY id DESC').get(q) as any).x; assert.ok(xp > 0); assert.equal(await p.locator('.xp-float').innerText(), `+${xp} XP`);
    assert.equal(await p.locator('.opt.wrong').count(), 0); await shot(p, 'm1-acerto'); await noHScroll(p); assert.deepEqual(p.errors, []);
  });

  it('movimento reduzido: sem tremor, sem deslize, só um esmaecer curto', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c } = await student('calmo@t.com'); const nx = (await c.get('/api/trail')).body.next; const p = await page(MOBILE, { reducedMotion: 'reduce' }); await home(p, 'calmo@t.com'); await p.click('a:has-text("Começar")'); await p.waitForSelector('h1.display'); assert.equal(await anim(p, 'main > *'), 'fade 120');
    await p.goto(`${s.baseUrl}/licao/${nx.lessonId}/questoes`); await p.waitForSelector('.q-prompt'); const k = key(Number(await p.locator('.opt').first().getAttribute('data-q'))); await p.locator('.opt').nth((k + 1) % 4).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
    assert.match(await anim(p, '.opt.wrong'), /^none/); assert.equal(await anim(p, '.sheet'), 'fade 120'); assert.match(await anim(p, '.track > span'), /^none/);
  });

  it('estrela: anel do tópico enche com as lições, acende ao dominar, esmaece com revisão vencida e reacende depois de revisar', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c, id } = await student('astro@t.com'); await pass(c); let topic = (await c.get('/api/trail')).body.subjects[0].topics[0]; assert.deepEqual([topic.status, topic.completedLessons, topic.totalLessons, topic.fading], ['in_progress', 1, 2, false]);
    const today = (await c.get('/api/today')).body; assert.deepEqual([today.next.topicCompleted, today.next.topicTotal], [1, 2]);
    const p = await page(); await home(p, 'astro@t.com'); const half = await p.evaluate("(() => { const a = document.querySelector('.next .arc').getAttribute('stroke-dasharray').split(' ').map(Number); return Math.round(100 * a[0] / a[1]); })()"); assert.equal(half, 50, 'metade do anel com 1 de 2 lições'); await shot(p, 'm2-hoje-meio');
    // conclui a última lição do tópico pela tela: a estrela acende com 12 brilhos
    await p.goto(`${s.baseUrl}/licao/${today.next.lessonId}/questoes`); await p.waitForSelector('.q-prompt');
    while (await p.locator('.q-prompt').count()) { const q = Number(await p.locator('.opt').first().getAttribute('data-q')); await p.locator('.opt').nth(key(q)).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); const last = (await p.locator('.sheet-btn').innerText()) === 'Ver resultado'; await p.click('.sheet-btn'); if (last) break; await p.waitForSelector('button:has-text("Verificar")'); }
    await p.waitForSelector('.star-wrap.lit'); assert.equal(await p.locator('.sparks i').count(), 12); assert.match(await text(p), new RegExp(`Estrela acesa: ${topic.name}`)); await shot(p, 'm3-estrela');
    topic = (await c.get('/api/trail')).body.subjects[0].topics[0]; assert.deepEqual([topic.status, topic.fading], ['mastered', false]);

    // uma questão do tópico vence: a estrela esmaece; a de outro tópico não muda nada
    const q = topic.lessons[0].id; const qid = (s.db.prepare("SELECT id FROM questions WHERE lesson_id = ? AND status = 'published' ORDER BY id LIMIT 1").get(q) as any).id;
    s.db.prepare("INSERT OR REPLACE INTO review_items (user_id, question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on) VALUES (?, ?, 1, 1, '2026-12-21', 1, 1, '2026-12-20')").run(id, qid);
    assert.equal((await c.get('/api/trail')).body.subjects[0].topics[0].fading, false, 'vence amanhã: hoje ainda brilha');
    s.db.prepare("UPDATE review_items SET due_date = '2026-12-20', last_reviewed_on = '2026-12-19' WHERE user_id = ? AND question_id = ?").run(id, qid);
    const tr = (await c.get('/api/trail')).body; assert.deepEqual(tr.subjects.flatMap((x: any) => x.topics).filter((x: any) => x.fading).map((x: any) => x.name), [topic.name]);
    await p.goto(`${s.baseUrl}/trilha`); await p.waitForSelector('.detail'); await p.click(`.node[aria-label="${topic.name}, concluído, precisa de revisão"]`); assert.match(await text(p), /Revise para reacender/); await shot(p, 'm4-esmaecendo');
    await p.click('.detail a:has-text("Revisar agora")'); await p.waitForSelector('.review-card'); await p.locator('.opt').nth(key(qid)).click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
    assert.equal((await c.get('/api/trail')).body.subjects[0].topics[0].fading, false, 'reacendeu'); assert.deepEqual(p.errors, []);
  });

  it('sequência em risco: só depois das 20h (fuso do aluno), com sequência viva e sem estudo hoje', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { id } = await student('risco@t.com'); const p = await page(); const risk = p.locator('[aria-label="Sequência em risco"]');
    const open = async (iso: string) => { now = new Date(iso); await p.clock.setFixedTime(now); await p.goto(`${s.baseUrl}/hoje`); await p.waitForSelector('.week'); };
    await home(p, 'risco@t.com'); await open('2026-12-21T01:00:00Z'); assert.equal(await risk.count(), 0, '21h, mas não há sequência a perder');
    s.db.prepare("INSERT INTO study_days (user_id, day, answers) VALUES (?, '2026-12-18', 3), (?, '2026-12-19', 3)").run(id, id);
    await open('2026-12-20T23:59:00Z'); assert.equal(await risk.count(), 0, '19h59'); await open('2026-12-21T00:00:00Z'); assert.match(await risk.innerText(), /Sua sequência de 2 dias termina hoje\. Responda 1 questão/); await shot(p, 'm5-risco');
    s.db.prepare("INSERT INTO study_days (user_id, day, answers) VALUES (?, '2026-12-20', 1)").run(id); await open('2026-12-21T01:00:00Z'); assert.equal(await risk.count(), 0, 'já estudou hoje'); now = NOW;
  });

  it('desktop: mapa por área e dias para a prova; celular não busca nem mostra; nenhum pedido sai do nosso servidor e as fontes carregam', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c } = await student('desk@t.com'); await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 5, examDate: '2027-03-01' }); await pass(c); await pass(c); const trail = (await c.get('/api/trail')).body;
    for (const vp of [DESKTOP, MOBILE]) {
      const p = await page(vp); const urls: string[] = []; p.on('request', (r: any) => urls.push(r.url())); await home(p, 'desk@t.com'); await p.waitForLoadState('networkidle');
      assert.deepEqual(urls.filter((u) => !u.startsWith(s.baseUrl) && !u.startsWith('data:')), []); assert.equal(await p.evaluate("document.fonts.check('16px Inter') && document.fonts.check('700 26px \"Space Grotesk\"') && [...document.fonts].filter(f => f.status === 'loaded').length >= 2"), true);
      if (vp === DESKTOP) { const m = trail.subjects[0]; const n = m.topics.filter((x: any) => x.status === 'mastered').length; assert.equal(n, 1); assert.match((await p.locator('.areas').innerText()).replace(/\s+/g, ' '), new RegExp(`${m.name} ${n} de ${m.topics.length} tópicos`)); assert.match((await p.locator('.nav-exam').innerText()).replace(/\s+/g, ' '), /ENEM 71 dias/i); await shot(p, 'm6-hoje-desktop'); }
      else { assert.equal(urls.filter((u) => u.endsWith('/api/trail')).length, 0); assert.equal(await p.locator('.nav-exam').isVisible(), false); await shot(p, 'm7-hoje-celular'); }
      await noHScroll(p); assert.deepEqual(p.errors, []);
    }
  });

  it('toda animação do CSS roda de verdade no uso normal, chega ao fim e não engasga em aparelho lento', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c, id } = await student('todas@t.com'); await pass(c); const p = await page();
    // texto, não função: o tsx injeta auxiliares que não existem no navegador
    await p.addInitScript(`window.mv = []; window.gaps = []; for (const k of ['animationstart', 'animationend']) document.addEventListener(k, (e) => mv.push([k.slice(9), e.animationName, e.elapsedTime]), true);
      (() => { let last = 0; requestAnimationFrame(function tick(n) { if (last) gaps.push(n - last); last = n; requestAnimationFrame(tick); }); })();`);
    const ran = new Map<string, number>(); const ended = new Set<string>(); const slow: Record<string, number[]> = {};
    const mark = async () => { await p.evaluate('mv.length = 0; gaps.length = 0'); };
    const take = async (where: string) => { await p.waitForTimeout(1300); const r = await p.evaluate('({ mv, gaps })') as { mv: [string, string, number][]; gaps: number[] }; for (const [k, n] of r.mv) { if (k === 'start') ran.set(n, (ran.get(n) ?? 0) + 1); if (k === 'end') ended.add(n); } slow[where] = r.gaps; await mark(); };
    /** Congela as animações em vários instantes e fotografa: é o "quadro a quadro" para conferir com os olhos. */
    const strip = async (name: string, times: number[]) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); for (const ms of times) { await p.evaluate(`document.getAnimations().forEach(a => { a.pause(); a.currentTime = ${ms}; })`); await p.screenshot({ path: path.join(shots, `q-${name}-${String(ms).padStart(4, '0')}.png`) }); } await p.evaluate('document.getAnimations().forEach(a => { a.currentTime = 0; a.play(); })'); };
    await home(p, 'todas@t.com'); await take('Hoje'); const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); // ~ celular simples
    await p.waitForTimeout(400); await mark(); await p.click('nav a:has-text("Trilha")'); await p.waitForSelector('.detail'); assert.equal(await p.locator('.node .pulse').count(), 1, 'tópico já começado também pulsa em "você está aqui"'); { const [h, a] = await p.evaluate("(() => ['.node .pulse', '.node .arc'].map(q => { const e = document.querySelector(q); return e.r.baseVal.value + parseFloat(getComputedStyle(e).strokeWidth) / 2 * (getComputedStyle(e).stroke === 'none' ? 0 : 1); }))()") as number[]; assert.ok(h! > a! + 4, `o halo (${h}) precisa aparecer fora do anel (${a})`); }
    if (shots) { await strip('pulso', [0, 600, 1200]); } await take('Trilha'); await p.waitForTimeout(4200); await take('pulso');
    await p.click('.detail a.btn-primary'); await p.waitForSelector('h1.display'); await take('abrir lição'); await p.click('a[aria-label=Fechar]'); await p.waitForSelector('.detail'); await take('fechar lição');
    const nx = (await c.get('/api/trail')).body.next; await p.goto(`${s.baseUrl}/licao/${nx.lessonId}/questoes`); await p.waitForSelector('.q-prompt'); await take('questão');
    let first = true; for (;;) { const q = Number(await p.locator('.opt').first().getAttribute('data-q')); const k = key(q); await p.locator('.opt').nth(first ? (k + 1) % 4 : k).click(); await mark(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); await take(first ? 'erro' : 'acerto'); first = false;
      const last = (await p.locator('.sheet-btn').innerText()) === 'Ver resultado'; await p.click('.sheet-btn'); if (last) break; await p.waitForSelector('button:has-text("Verificar")'); }
    await p.waitForSelector('.star-wrap.lit'); await take('estrela'); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    assert.ok((s.db.prepare('SELECT answers a FROM study_days WHERE user_id = ?').get(id) as any).a >= 5); await p.goto(`${s.baseUrl}/hoje`); await p.waitForSelector('.flame'); await p.waitForTimeout(400); await take('meta batida');
    const declared = await p.evaluate("[...document.styleSheets].flatMap(x => [...x.cssRules]).filter(r => r.type === 7).map(r => r.name)") as string[]; assert.ok(declared.length >= 13, String(declared));
    assert.deepEqual(declared.filter((n) => !ran.has(n) && n !== 'sc-hot' /* destaque das animações de aula: provado em e2e-packages */ && n !== 'fade' /* só em carga lenta e no modo de movimento reduzido, testado à parte */), [], 'declarada, mas nunca rodou'); assert.deepEqual([...ran.keys()].filter((n) => !ended.has(n)), [], 'rodou e não terminou');
    const rows = Object.entries(slow).map(([k, g]) => { const o = [...g].sort((a, b) => a - b); return [k, g.length, Math.round(o[Math.floor(o.length * 0.95)] ?? 0), Math.round(o.at(-1) ?? 0)] as const; }); t.diagnostic(rows.map((r) => `${r[0]}: ${r[1]} quadros, p95 ${r[2]} ms, pior ${r[3]} ms`).join(' | ')); t.diagnostic([...ran].map(([k, v]) => `${k}×${v}`).join(' '));
    for (const [k, n, p95] of rows) assert.ok(n >= 20 && p95 <= 50, `${k}: p95 de ${p95} ms entre quadros`); assert.deepEqual(p.errors, []);

    if (shots) { // tiras para conferência visual
      const { c: c2 } = await student('tiras@t.com'); await pass(c2); const n2 = (await c2.get('/api/trail')).body.next; await p.context().clearCookies(); await home(p, 'tiras@t.com'); await p.goto(`${s.baseUrl}/licao/${n2.lessonId}/questoes`); await p.waitForSelector('.q-prompt'); let f = true;
      for (;;) { const q = Number(await p.locator('.opt').first().getAttribute('data-q')); const k = key(q); const l = p.locator('.opt').nth(f ? (k + 1) % 4 : k); await l.click(); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet'); await strip(f ? 'erro' : 'acerto', [0, 60, 140, 280, 600, 1000]); f = false; const last = (await p.locator('.sheet-btn').innerText()) === 'Ver resultado'; await p.click('.sheet-btn'); if (last) break; await p.waitForSelector('button:has-text("Verificar")'); }
      await p.waitForSelector('.star-wrap.lit'); await strip('estrela', [0, 120, 250, 400, 600, 900]);
    }
  });
});
