/** E2E (Chromium): app do estudante, etapa 7.1 (navegação e trilha). Pula sem Playwright/Chromium. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { placeLessonIn } from '../src/server/modules/curriculum/paths';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const PASS = 'senha-forte-123'; const NOW = new Date('2026-12-20T15:00:00Z');
const MOBILE = { width: 390, height: 844 }; const DESKTOP = { width: 1200, height: 900 };

describe('app do estudante: trilha e navegação (E2E)', { timeout: 180_000 }, () => {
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

  async function student(email: string, name: string) {
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name, email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
    return c;
  }
  const STATUS: Record<string, string> = { locked: 'bloqueado', available: 'disponível', in_progress: 'em progresso', mastered: 'concluído' };

  it('trilha mostra os tópicos reais da API, na ordem, com estado e "você está aqui"; trocar de disciplina e abrir tópico bloqueado', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('ana@t.com', 'Ana Trilha');
    const api = (await c.get('/api/trail')).body; const next = api.next;
    const p = await page(); await login(p, 'ana@t.com'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.click('nav a:has-text("Trilha")'); await p.waitForSelector('h1:has-text("Trilha ENEM")');
    assert.equal(new URL(p.url()).pathname, '/trilha'); assert.equal(await p.locator('nav a[aria-current=page]').innerText(), 'Trilha');

    const subj = api.subjects.find((x: any) => x.name === next.subjectName);
    assert.equal(await p.locator('[role=tab][aria-selected=true]').innerText(), subj.name, 'abre na disciplina da próxima lição');
    const labels: string[] = await p.evaluate("Array.from(document.querySelectorAll('.node')).map(e => e.getAttribute('aria-label'))");
    assert.deepEqual(labels, subj.topics.map((x: any) => `${x.name}, ${STATUS[x.status]}${x.name === next.topicName ? ', você está aqui' : ''}`));
    assert.equal(await p.locator('.here').count(), 1);
    const done = subj.topics.filter((x: any) => x.status === 'mastered').length;
    assert.match(await text(p), new RegExp(`${done} de ${subj.topics.length} ${subj.topics.length === 1 ? 'estrela acesa' : 'estrelas acesas'}`));
    // detalhe do tópico atual: lições na ordem da API
    const cur = subj.topics.find((x: any) => x.name === next.topicName);
    assert.equal(await p.locator('.detail .card-title').innerText(), cur.name);
    assert.deepEqual(await p.locator('.lesson .strong').allInnerTexts(), cur.lessons.map((l: any) => l.title));
    await noHScroll(p); await shot(p, '50-trilha-celular');

    // tópico bloqueado explica o motivo (pré-requisito pelo nome)
    const locked = subj.topics.find((x: any) => x.status === 'locked');
    if (locked) {
      await p.click(`.node[aria-label^="${locked.name},"]`);
      assert.equal(await p.locator('.detail .card-title').innerText(), locked.name);
      const pre = subj.topics.find((x: any) => x.id === locked.prerequisites[0]?.id);
      assert.match(await p.locator('.detail .banner').innerText(), pre ? new RegExp(`Conclua “${pre.name}”`) : /Conclua/);
      assert.equal(await p.locator('.node[aria-pressed=true]').count(), 1);
    }
    // outra disciplina
    const other = api.subjects.find((x: any) => x.id !== subj.id);
    if (other) {
      await p.click(`[role=tab]:has-text("${other.name}")`);
      assert.equal(await p.locator('.node').count(), other.topics.length);
      assert.equal(await p.locator('.here').count(), 0, 'o marcador só aparece na disciplina da próxima lição');
    }
    assert.deepEqual(p.errors, []);
  });

  it('depois de estudar, o estado da trilha na tela acompanha a API; atualizar mantém a rota', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const c = await student('bia@t.com', 'Bia Estudo');
    const first = (await c.get('/api/trail')).body.next;
    const att = (await c.post(`/api/lessons/${first.lessonId}/attempts`)).body;
    for (const q of att.questions) await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: 0 });
    assert.equal((await c.post(`/api/attempts/${att.attemptId}/finish`)).status, 200);
    const api = (await c.get('/api/trail')).body;
    const p = await page(DESKTOP); await login(p, 'bia@t.com'); await p.waitForSelector('h1:has-text("Hoje")'); await p.goto(`${s.baseUrl}/trilha`); await p.waitForSelector('h1:has-text("Trilha ENEM")');
    const subj = api.subjects.find((x: any) => x.name === api.next.subjectName);
    const labels: string[] = await p.evaluate("Array.from(document.querySelectorAll('.node')).map(e => e.getAttribute('aria-label'))");
    assert.deepEqual(labels.map((l) => l.split(', ')[1]), subj.topics.map((x: any) => STATUS[x.status]));
    const cur = subj.topics.find((x: any) => x.name === api.next.topicName);
    const completed = cur.lessons.filter((l: any) => l.status === 'completed').length;
    assert.equal(await p.locator('.lesson.completed').count(), completed);
    assert.match(await text(p), new RegExp(`${completed} de ${cur.totalLessons} lições concluídas`));
    await p.reload(); await p.waitForSelector('h1:has-text("Trilha ENEM")');
    await shot(p, '51-trilha-desktop'); await noHScroll(p);
    assert.deepEqual(p.errors, []);
  });

  it('navegação: barra inferior no celular, menu lateral no desktop; só rotas existentes; Hoje ↔ Trilha', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student('caio@t.com', 'Caio Nav');
    const m = await page(); await login(m, 'caio@t.com'); await m.waitForSelector('h1:has-text("Hoje")');
    assert.deepEqual(await m.locator('nav[aria-label="Navegação principal"] a').allInnerTexts(), ['Hoje', 'Trilha', 'Revisar', 'Simulados', 'Perfil'], 'sem botões para telas inexistentes (Ranking fora do início)');
    const box = await m.locator('nav').boundingBox(); assert.ok(box.y + box.height >= 843 && box.height >= 76, 'barra no rodapé');
    for (const a of await m.locator('nav a').all()) assert.ok((await a.boundingBox()).height >= 44);
    assert.equal(await m.locator('nav a[aria-current=page]').innerText(), 'Hoje');
    await m.click('nav a:has-text("Trilha")'); await m.waitForSelector('h1:has-text("Trilha ENEM")'); await m.goBack(); await m.waitForSelector('h1:has-text("Hoje")');
    await noHScroll(m);
    const d = await page(DESKTOP); await login(d, 'caio@t.com'); await d.waitForSelector('h1:has-text("Hoje")');
    const nb = await d.locator('nav').boundingBox(); assert.ok(nb.x === 0 && nb.width >= 230 && nb.height >= 800, 'menu lateral à esquerda');
    assert.ok((await d.locator('main').boundingBox()).x >= 240, 'conteúdo não fica sob o menu');
    await shot(d, '52-hoje-desktop-nav');
    assert.deepEqual([...m.errors, ...d.errors], []);
  });

  it('matéria longa: só a unidade atual abre; tocar abre outra, mostra o cartão ali mesmo e rola até ele; Matérias mostra áreas e o que falta', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const q = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any; const src = q("SELECT id FROM lessons WHERE slug = 'razao-escala'").id;
    const slugs = ['operacoes-e-fracoes', 'equacoes-e-sistemas', 'graficos-e-tabelas', 'media-mediana-e-moda', 'dispersao-de-dados', 'contagem', 'probabilidade', 'angulos-e-poligonos', 'prismas-e-cilindros', 'progressoes', 'povos-indigenas'];
    for (const slug of slugs) { const l = Number(s.db.prepare("INSERT INTO lessons (topic_id, slug, title, summary, position, status) VALUES ((SELECT id FROM topics WHERE slug = ?), 'l', 'Lição de teste', 'r', 1, 'published')").run(slug).lastInsertRowid); placeLessonIn(s.db, l, null);
      const n = Number(s.db.prepare("INSERT INTO questions (key, lesson_id, position, prompt, explanation, difficulty, source, bank_id) SELECT 'teste.' || ?, ?, 1, prompt, explanation, difficulty, source, bank_id FROM questions WHERE lesson_id = ? LIMIT 1").run(slug, l, src).lastInsertRowid); s.db.prepare("INSERT INTO question_options (question_id, position, label, is_correct) VALUES (?, 0, 'a', 1), (?, 1, 'b', 0), (?, 2, 'c', 0), (?, 3, 'd', 0)").run(n, n, n, n); }
    const c = new Client(s.baseUrl); await c.post('/api/auth/register', { name: 'Uni', email: 'uni@t.com', password: PASS }); await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    const p = await page(); await p.goto(`${s.baseUrl}/`); await p.click('button:has-text("Já tenho conta")'); await p.fill('input[name=email]', 'uni@t.com'); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]'); await p.waitForSelector('h1:has-text("Hoje")');
    await p.goto(`${s.baseUrl}/trilha`); await p.waitForSelector('.unit'); assert.equal(await p.locator('.unit').count(), 6); assert.deepEqual(await p.locator('.unit.open .unit-name').allInnerTexts(), ['Matemática básica']); await shot(p, '53-unidades');
    const head = p.locator('.unit-head:has-text("Estatística e probabilidade")'); await head.click(); assert.equal(await head.getAttribute('aria-expanded'), 'true'); assert.equal(await p.locator('.unit.open >> nth=1 >> .node').count(), 5);
    await p.click('.node[aria-label^="Gráficos e tabelas"]'); await p.waitForSelector('.unit:has-text("Estatística e probabilidade") .detail h3:has-text("Gráficos e tabelas")'); assert.equal(await p.locator('.detail').count(), 1); assert.equal(await p.locator('.unit.open').count(), 2, 'escolher tópico não fecha outra unidade');
    await p.waitForTimeout(900); const box = await p.locator('.detail a.btn-primary').boundingBox(); assert.ok(box && box.y > 0 && box.y + box.height <= 844 - 84, `botão à vista, acima do menu: ${JSON.stringify(box)}`); await shot(p, '54-unidade-aberta');
    await head.click(); assert.equal(await head.getAttribute('aria-expanded'), 'false', 'fecha mesmo com tópico escolhido dentro');
    await p.click('a:has-text("Todas as matérias")'); await p.waitForSelector('h1:has-text("Matérias")'); assert.equal(await p.title(), 'Matérias · STUDIUM'); assert.deepEqual(await p.locator('main h2').allInnerTexts(), ['Matemática', 'Linguagens', 'Ciências da Natureza', 'Ciências Humanas', 'Redação']);
    const human = (await p.locator('section[aria-label="Ciências Humanas"]').innerText()).replace(/\s+/g, ' '); assert.match(human, /História 0 de 1 tópico concluído · 1 lição Em preparação: Geografia, Filosofia, Sociologia/); assert.equal(await p.locator('section[aria-label="Redação"] a').count(), 0, 'sem conteúdo não vira link'); await shot(p, '55-materias');
    await p.click('a.subject-card:has-text("História")'); await p.waitForSelector('h1:has-text("História")'); assert.deepEqual(p.errors, []);
  });

  it('voltar a uma tela já vista não passa por "Carregando"; depois de estudar, os números vêm novos', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await page(); await p.goto(`${s.baseUrl}/`); await p.click('button:has-text("Já tenho conta")'); await p.fill('input[name=email]', 'uni@t.com'); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]'); await p.waitForSelector('.hero-title');
    await p.click('nav a:has-text("Trilha")'); await p.waitForSelector('.unit'); let slow = true; await p.route('**/api/**', async (r: any) => { if (slow && r.request().method() === 'GET') await new Promise((k) => setTimeout(k, 1200)); await r.continue().catch(() => {}); });
    await p.click('nav a:has-text("Hoje")'); await p.waitForSelector('.hero-title', { timeout: 500 }); assert.equal(await p.locator('.loading').count(), 0); slow = false; assert.match(await p.locator('.hero-title').innerText(), /^0 de/);
    const id = (s.db.prepare("SELECT id FROM lessons WHERE slug = 'razao-escala'").get() as any).id; await p.click('nav a:has-text("Trilha")'); await p.click('.detail a.btn-primary'); await p.click('a:has-text("Iniciar lição")'); await p.waitForURL(new RegExp(`/licao/${id}/questoes`)); await p.click('.opt >> nth=0'); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet');
    await p.click('[aria-label^="Sair da lição"]'); await p.click('nav a:has-text("Hoje")'); await p.waitForSelector('.hero-title'); assert.match(await p.locator('.hero-title').innerText(), /^1 de/, 'nunca mostra o número antigo'); assert.deepEqual(p.errors, []);
  });
});
