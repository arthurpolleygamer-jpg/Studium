/** E2E (Chromium): app do estudante, folga, disciplina, instalação e sem internet. Pula sem Playwright/Chromium. */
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

describe('app do estudante: folga, disciplina e instalação (E2E)', { timeout: 180_000 }, () => {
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
  const study = (id: number, from: string, n: number) => { for (let i = 0; i < n; i++) s.db.prepare('INSERT INTO study_days (user_id, day, answers) VALUES (?, ?, 3)').run(id, new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)); };
  const key = (qid: number) => (s.db.prepare('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1').get(qid) as any).p as number;

  it('folga: guardada → avisa à noite que protege → usada: semana e aviso explicam → estudou: aviso some, sequência segue', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const { c, id } = await student('folga@t.com'); const p = await page(); const open = async (iso: string) => { now = new Date(iso); await p.clock.setFixedTime(now); await p.goto(`${s.baseUrl}/hoje`); await p.waitForSelector('.week'); return text(p); };
    now = NOW; await p.clock.setFixedTime(now); await login(p, 'folga@t.com'); await p.waitForSelector('.week'); assert.match(await text(p), /Estude mais 7 dias seguidos para ganhar uma folga/);
    study(id, '2026-12-09', 7); // qua 9 a ter 15/12
    assert.match(await open('2026-12-16T15:00:00Z'), /1 folga guardada\. Próxima em 7 dias de estudo/);
    let b = await open('2026-12-17T01:00:00Z'); assert.match(b, /se não estudar hoje, uma protege sua sequência/); assert.equal(await p.locator('.risk').count(), 0, 'com folga não há risco');
    b = await open('2026-12-17T15:00:00Z'); assert.match(b, /Uma folga protegeu sua sequência de 7 dias/); assert.equal(await p.locator('.day[aria-label="quarta: protegido por folga"] .dot.ice').count(), 1); assert.equal(await p.locator('[aria-label="Semana: 2 de 7 dias estudados"]').count(), 1, 'dia coberto não conta como estudado'); await shot(p, 'f1-folga-usada');
    assert.equal((await c.get('/api/today')).body.streak.freezes, 0);
    const nx = (await c.get('/api/trail')).body.next; const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body; await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: att.questions[0].id, position: key(att.questions[0].id) });
    b = await open('2026-12-17T16:00:00Z'); assert.equal(await p.locator('[aria-label="Folga usada"]').count(), 0); assert.equal(await p.locator('[aria-label="Sequência: 8 dias"]').count(), 1);
    // segunda seguinte, com estudo de sexta a domingo: o aviso da semana passada não reaparece
    study(id, '2026-12-18', 3); await open('2026-12-21T15:00:00Z'); assert.equal(await p.locator('[aria-label="Sequência: 11 dias"]').count(), 1); assert.equal(await p.locator('[aria-label="Folga usada"]').count(), 0);
    await noHScroll(p); assert.deepEqual(p.errors, []); now = NOW;
  });

  it('disciplina: números batem com a API; ponto de atenção só com evidência; botão leva à lição; voltar mantém a disciplina', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; const { c } = await student('disc@t.com'); const p = await page(); await login(p, 'disc@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    const subj = (await c.get('/api/trail')).body.subjects as any[]; const last = subj.at(-1); await p.goto(`${s.baseUrl}/trilha`); await p.waitForSelector('.detail'); await p.click(`[role=tab]:has-text("${last.name}")`); await p.click(`a[aria-label="Ver resumo de ${last.name}"]`); await p.waitForSelector('.topics');
    assert.equal(new URL(p.url()).pathname, `/disciplina/${last.slug}`); assert.equal(await p.locator('h1').innerText(), last.name); assert.match(await text(p), /Sem dados/); assert.doesNotMatch(await text(p), /\d%|Ponto de atenção/); assert.equal(await p.locator('nav a[aria-current=page]').innerText(), 'Trilha');
    await p.click('a[aria-label="Voltar à trilha"]'); await p.waitForSelector('.detail'); assert.equal(await p.locator('[role=tab][aria-selected=true]').innerText(), last.name, 'volta para a mesma disciplina');

    // erra bastante em Matemática até o motor classificar o tópico como frágil
    for (let day = 0; day < 4; day++) { now = new Date(NOW.getTime() - (4 - day) * 86_400_000); const nx = (await c.get('/api/trail')).body.next; const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body; for (const [i, q] of att.questions.entries()) await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: i === 0 ? key(q.id) : (key(q.id) + 1) % 4 }); await c.post(`/api/attempts/${att.attemptId}/finish`); }
    now = NOW; const m = (await c.get('/api/mastery')).body.topics.filter((x: any) => x.subjectSlug === subj[0].slug); const ans = m.reduce((n: number, x: any) => n + x.evidence.answers, 0); const ok = m.reduce((n: number, x: any) => n + x.evidence.correct, 0); const frag = m.filter((x: any) => x.state === 'fragil');
    await p.goto(`${s.baseUrl}/disciplina/${subj[0].slug}`); await p.waitForSelector('.topics'); const b = await text(p); assert.match(b, new RegExp(`${ans} Questões`)); assert.match(b, new RegExp(`${Math.round((ok / ans) * 100)}% Acertos`));
    assert.ok(frag.length > 0, 'o cenário precisa gerar um tópico frágil'); assert.match(b, new RegExp(`Ponto de atenção: ${frag[0].name}\\. ${frag[0].evidence.correct} de ${frag[0].evidence.answers} respostas corretas`));
    assert.deepEqual(await p.locator('.topic .grow .strong').allInnerTexts(), subj[0].topics.map((x: any) => x.name)); await shot(p, 'f2-disciplina');
    const nx = (await c.get('/api/trail')).body.next; assert.equal(await p.locator('main a.btn-primary').getAttribute('href'), `/licao/${nx.lessonId}`);
    await p.goto(`${s.baseUrl}/disciplina/nao-existe`); await p.waitForSelector('h1:has-text("Disciplina não encontrada")'); await noHScroll(p); assert.deepEqual(p.errors, []);
  });

  it('sem internet: aviso dentro do app; abrir uma página mostra a tela própria; nada pessoal fica guardado; volta sozinho', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; await student('off@t.com'); const p = await page(); await login(p, 'off@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.evaluate('navigator.serviceWorker.ready.then(() => true)'); await p.reload(); await p.waitForSelector('h1:has-text("Hoje")');
    await p.context().setOffline(true); await p.waitForSelector('.offline-bar:has-text("Sem internet")');
    await p.goto(`${s.baseUrl}/trilha`).catch(() => {}); await p.waitForSelector('h1:has-text("Você está sem internet")'); await shot(p, 'f3-sem-internet');
    const cached = await p.evaluate("(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; })()") as string[]; assert.ok(cached.includes('/offline.html')); assert.ok(!cached.some((u) => u.startsWith('/api') || u === '/app.js'), cached.join());
    await p.context().setOffline(false); await p.click('a:has-text("Tentar de novo")'); await p.waitForSelector('h1:has-text("Hoje")'); assert.equal(await p.locator('.offline-bar').count(), 0);
  });

  it('instalar: o botão só existe quando o navegador oferece; no iPhone, instrução; instalado, nada', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    now = NOW; await student('inst@t.com'); const box = '[aria-label="Instalar o app"]'; const p = await page(); await login(p, 'inst@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.click('nav a:has-text("Perfil")'); await p.click('a[aria-label=Configurações]'); await p.waitForSelector('select'); assert.equal(await p.locator(box).count(), 0);
    await p.evaluate("(() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => { window.__asked = (window.__asked || 0) + 1; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); })()"); await p.click(`${box} button`); await p.waitForSelector(box, { state: 'detached' }); assert.equal(await p.evaluate('window.__asked'), 1);
    const i = await page(MOBILE, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }); await login(i, 'inst@t.com'); await i.waitForSelector('h1:has-text("Hoje")'); await i.goto(`${s.baseUrl}/perfil/configuracoes`); await i.waitForSelector(box); assert.match(await i.locator(box).innerText(), /Adicionar à Tela de Início/); assert.equal(await i.locator(`${box} button`).count(), 0);
  });
});
