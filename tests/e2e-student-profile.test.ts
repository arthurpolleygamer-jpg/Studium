/** E2E (Chromium): app do estudante, etapa 7.4 (perfil, estatísticas e configurações). Pula sem Playwright/Chromium. */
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

describe('app do estudante: perfil (E2E)', { timeout: 180_000 }, () => {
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

  async function student(email: string, extra: Record<string, unknown> = {}) {
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Paula Perfil Souza', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10, ...extra })).status, 200);
    return { c, uid: (s.db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any).id as number };
  }
  const dbq = (sql: string, ...a: any[]) => s.db.prepare(sql).all(...a) as any[];
  const correctPos = (qid: number) => dbq('SELECT position FROM question_options WHERE question_id = ? AND is_correct = 1', qid)[0].position as number;
  /** Responde a próxima lição pela API: as `wrong` primeiras erradas, as demais certas. Devolve a lição. */
  async function study(c: Client, wrong: number) {
    const nx = (await c.get('/api/trail')).body.next; const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body;
    for (let i = 0; i < att.questions.length; i++) {
      const q = att.questions[i]; const k = correctPos(q.id); const pos = i < wrong ? q.options.map((o: any) => o.position).find((x: number) => x !== k) : k;
      assert.equal((await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: pos })).status, 200);
    }
    assert.equal((await c.post(`/api/attempts/${att.attemptId}/finish`)).status, 200); return att;
  }

  it('perfil: iniciais, objetivo e prova, nível/XP, sequência, estrelas e questões batem com o servidor; sem conquistas inventadas', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { c, uid } = await student('paula@t.com', { examDate: '2027-03-01' }); await study(c, 1);
    const xp = (await c.get('/api/me/xp')).body.xp; const trail = (await c.get('/api/trail')).body;
    const stars = trail.subjects.flatMap((x: any) => x.topics).filter((x: any) => x.status === 'mastered').length;
    const answers = dbq('SELECT COALESCE(SUM(answers),0) n FROM study_days WHERE user_id = ?', uid)[0].n;
    const p = await page(); await login(p, 'paula@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.click('nav a:has-text("Perfil")'); await p.waitForSelector('.level'); const b = await text(p);
    assert.equal(new URL(p.url()).pathname, '/perfil'); assert.equal(await p.locator('nav a[aria-current=page]').innerText(), 'Perfil');
    assert.equal(await p.locator('.avatar').innerText(), 'PS'); assert.match(b, /Paula/); assert.match(b, /ENEM · prova em 71 dias/);
    assert.match(b, new RegExp(`Nível ${xp.level} · ${xp.rank}`)); assert.match(b, new RegExp(`${xp.xpIntoLevel.toLocaleString('pt-BR')} / ${xp.xpForNextLevel.toLocaleString('pt-BR')} XP`));
    assert.match(b, xp.nextRank ? new RegExp(`Faltam ${xp.nextRank.xpNeeded.toLocaleString('pt-BR')} XP para ${xp.nextRank.name}`) : /posto mais alto/);
    assert.match(b, new RegExp(`1 Sequência`)); assert.match(b, new RegExp(`${stars} Estrelas?`)); assert.match(b, new RegExp(`${answers} Questões`));
    assert.doesNotMatch(b, /Conquistas/); assert.equal(await p.locator('a[aria-label=Configurações]').count(), 1);
    await noHScroll(p); await shot(p, '80-perfil-celular');
    await p.click('a:has-text("Estatísticas completas")'); await p.waitForSelector('h1:has-text("Estatísticas")');
    await p.click('a[aria-label="Voltar ao perfil"]'); await p.waitForSelector('.level');
    assert.deepEqual(p.errors, []);
  });

  it('estatísticas: barras por dia conferem com o banco (semana e mês), acertos por área e "sem dados"', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { c, uid } = await student('stats@t.com'); const att = await study(c, 1); // N questões, 1 errada, na lição de Matemática
    const n = att.questions.length;
    // dias de estudo extras, a 3 e a 20 dias de hoje (2026-12-20); o dia de hoje já tem `n` da lição
    s.db.prepare("INSERT INTO study_days (user_id, day, answers) VALUES (?, '2026-12-17', 6), (?, '2026-11-30', 4)").run(uid, uid);
    const p = await page(); await login(p, 'stats@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/perfil/estatisticas`); await p.waitForSelector('.chart');
    const bars = async () => p.evaluate("Object.fromEntries(Array.from(document.querySelectorAll('.chart rect')).map(r => [r.getAttribute('data-day'), Number(r.getAttribute('data-answers'))]))") as Promise<Record<string, number>>;
    let w = await bars(); assert.equal(Object.keys(w).length, 7); assert.equal(w['2026-12-20'], n); assert.equal(w['2026-12-17'], 6); assert.equal(w['2026-12-14'], 0);
    assert.match(await text(p), new RegExp(`Total: ${n + 6}`));
    await p.click('[role=tab]:has-text("Mês")'); await p.waitForSelector('.chart g:nth-child(30)'); assert.equal(await p.locator('.chart g:nth-child(31)').count(), 0);
    w = await bars(); assert.equal(w['2026-11-30'], 4); assert.equal(w['2026-12-17'], 6); assert.equal(Object.keys(w)[0], '2026-11-21'); assert.match(await text(p), new RegExp(`Total: ${n + 10}`));
    // acertos por área: só Matemática tem respostas (n-1 certas de n); as demais "sem dados" (nunca 0%)
    const area = async (name: string) => (await p.locator(`.area:has(span:text-is("${name}"))`).innerText()).replace(/\s+/g, ' ');
    const pct = Math.round(((n - 1) / n) * 100);
    assert.match(await area('Matemática'), new RegExp(`${pct}% .*${n - 1} de ${n} respostas corretas`));
    const others = await p.locator('.area').allInnerTexts(); assert.equal(others.filter((x: string) => /sem dados/.test(x)).length, others.length - 1); assert.doesNotMatch(others.join(' '), /\b0%/);
    const topics = dbq("SELECT COUNT(*) n FROM topics t WHERE EXISTS (SELECT 1 FROM goal_lessons x JOIN goals g ON g.id = x.goal_id JOIN lessons l ON l.id = x.lesson_id WHERE g.slug = 'enem' AND l.topic_id = t.id)")[0].n;
    const stateSum = (await p.locator('[aria-label="Domínio dos tópicos"] .strong').allInnerTexts()).slice(1).reduce((x: number, y: string) => x + Number(y), 0);
    assert.equal(stateSum, topics, 'todo tópico está em exatamente um estado');
    await shot(p, '81-estatisticas'); await noHScroll(p); assert.deepEqual(p.errors, []);
  });

  it('estatísticas sem estudo: não inventa gráfico nem porcentagem', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student('zero@t.com'); const p = await page(); await login(p, 'zero@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/perfil/estatisticas`);
    await p.waitForSelector('.area'); const b = await text(p);
    assert.match(b, /ainda não respondeu questões neste período/); assert.equal(await p.locator('.chart').count(), 0); assert.doesNotMatch(b, /\d+%/); assert.match(b, /sem dados/);
  });

  it('configurações: meta e prova, fuso, senha (erro e sucesso) e sair', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { c, uid } = await student('conf@t.com'); const NEW = 'outra-senha-456';
    const p = await page(); await login(p, 'conf@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); assert.match(await text(p), /0 de 12 questões/);
    await p.click('nav a:has-text("Perfil")'); await p.click('a[aria-label=Configurações]'); await p.waitForSelector('h1:has-text("Configurações")'); await shot(p, '82-configuracoes');
    // meta: 20 min = 24 questões; data da prova
    assert.equal(await p.locator('input[name=minutes]:checked').getAttribute('value'), '10');
    await p.check('input[name=minutes][value="20"]'); await p.fill('input[name=examDate]', '2027-01-10'); await p.click('button:has-text("Salvar meta")'); await p.waitForSelector('.banner-ok:has-text("Meta salva")');
    const g = (await c.get('/api/me/goal')).body.goal; assert.deepEqual([g.dailyMinutes, g.dailyQuestionTarget, g.examDate], [20, 24, '2027-01-10']);
    await p.reload(); await p.waitForSelector('h1:has-text("Configurações")'); assert.equal(await p.locator('input[name=minutes]:checked').getAttribute('value'), '20'); assert.equal(await p.inputValue('input[name=examDate]'), '2027-01-10');
    // fuso
    assert.equal(await p.locator('button:has-text("Salvar fuso")').isDisabled(), true, 'sem mudança, não salva');
    await p.selectOption('select[name=timezone]', 'America/Sao_Paulo'); await p.click('button:has-text("Salvar fuso")'); await p.waitForSelector('.banner-ok:has-text("Fuso salvo")');
    assert.equal(dbq('SELECT timezone FROM users WHERE id = ?', uid)[0].timezone, 'America/Sao_Paulo');
    // senha: atual errada → erro; curta → erro por campo; certa → troca
    await p.fill('input[name=currentPassword]', 'errada-errada'); await p.fill('input[name=newPassword]', NEW); await p.click('button:has-text("Trocar senha")');
    await p.waitForSelector('[aria-label=Senha] .banner-error:has-text("Senha atual incorreta")');
    await p.fill('input[name=currentPassword]', PASS); await p.fill('input[name=newPassword]', 'curta'); await p.click('button:has-text("Trocar senha")');
    await p.waitForSelector('[aria-label=Senha] .banner-error:has-text("ao menos 8")');
    await p.fill('input[name=newPassword]', NEW); await p.click('button:has-text("Trocar senha")'); await p.waitForSelector('[aria-label=Senha] .banner-ok:has-text("Senha alterada")');
    assert.equal(await p.inputValue('input[name=currentPassword]'), '', 'campos de senha são limpos');
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'conf@t.com', password: PASS })).status, 401); assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'conf@t.com', password: NEW })).status, 200);
    // sair
    await p.click('button:has-text("Sair da conta")'); await p.waitForSelector('h1:has-text("Sua prova")');
    await p.goto(`${s.baseUrl}/perfil`); await p.waitForSelector('h1:has-text("Sua prova")');
    assert.deepEqual(p.errors, []);
  });

  it('desktop: perfil ao lado do menu', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student('desk@t.com'); const p = await page(DESKTOP); await login(p, 'desk@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.click('nav a:has-text("Perfil")'); await p.waitForSelector('.level');
    await shot(p, '83-perfil-desktop'); await noHScroll(p); assert.deepEqual(p.errors, []);
  });
});
