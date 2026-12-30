/** E2E (Chromium): acessibilidade (axe), celular e navegação do painel da equipe, com dados em todas as telas. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { examplePackage } from '../src/server/modules/packages/guide';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const PASS = 'senha-forte-123';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

describe('painel: acessibilidade e celular (E2E)', { timeout: 280_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let backups: string; let skip = false; const ids: Record<string, number> = {};
  const shots = process.env['STUDIUM_SHOTS']; const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any;
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir(); backups = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out, backupDir: backups }); const C: Record<string, Client> = {};
    for (const r of ['editor', 'reviewer', 'admin', 'superadmin', 'student'] as Role[]) { const c = C[r] = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201); s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`); }
    const lesson = one('SELECT id FROM lessons LIMIT 1').id; const topic = one('SELECT topic_id t FROM lessons WHERE id = ?', lesson).t; const qs = (s.db.prepare('SELECT id FROM questions LIMIT 3').all() as any[]).map((r) => r.id);
    const mk = async (entityType: string, data: object) => { const r = await C['editor']!.post('/api/admin/revisions', { entityType, entityId: null, data }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.revision.id as number; };
    const q = (prompt: string) => ({ lessonId: lesson, prompt, options: ['12 metros', '14 metros', '16 metros', '18 metros', '20 metros'], correct: 3, explanation: 'Some os quatro lados.', difficulty: 'medio', source: 'autoral' });
    ids['q'] = await mk('question', q('Um terreno retangular tem lados de 4 m e 5 m. Quantos metros de cerca são necessários para contornar todo o terreno?'));
    ids['l'] = await mk('lesson', { topicId: topic, title: 'Perímetro de figuras planas', summary: 'Somando os lados.', xpReward: 20, blocks: [{ kind: 'text', body: 'O **perímetro** é a soma dos lados.' }] });
    ids['e'] = await mk('exam', { goalId: one('SELECT id FROM goals LIMIT 1').id, title: 'Simulado 1', description: 'Curto', durationMinutes: 30, questionIds: qs });
    assert.equal((await C['editor']!.raw('POST', '/api/admin/packages', { body: await examplePackage(), headers: { 'Content-Type': 'application/zip', 'X-Filename': 'exemplo.studium' } })).status, 201);
    ids['rev'] = await mk('question', q('Qual é o perímetro de um quadrado de lado 7 cm?')); await C['editor']!.post(`/api/admin/revisions/${ids['rev']}/submit`);
    ids['ok'] = await mk('question', q('Qual é o perímetro de um triângulo de lados 3, 4 e 5?')); await C['editor']!.post(`/api/admin/revisions/${ids['ok']}/submit`); await C['reviewer']!.post(`/api/admin/revisions/${ids['ok']}/approve`);
    await C['student']!.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); const att = (await C['student']!.post(`/api/lessons/${lesson}/attempts`)).body; await C['student']!.post(`/api/attempts/${att.attemptId}/answers`, { questionId: qs[0], position: 0 }); const rr = await C['student']!.post(`/api/questions/${qs[0]}/reports`, { reason: 'wrong_answer', note: 'Achei que era a outra.' }); ids['report'] = rr.status;
    await C['superadmin']!.post('/api/admin/backups');
  });
  after(async () => { await browser?.close(); await s?.close(); for (const d of [out, backups]) if (d) fs.rmSync(d, { recursive: true, force: true }); });
  async function as(who: string, width = 1280, height = 900): Promise<any> {
    const ctx = await browser.newContext({ viewport: { width, height }, locale: 'pt-BR', bypassCSP: true }); const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    await p.goto(`${s.baseUrl}/admin`); await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]'); await p.waitForSelector('.shell main h1'); return p;
  }
  const settle = async (p: any) => { await p.waitForSelector('.shell main h1'); await p.waitForLoadState('networkidle'); await p.waitForSelector('main .loading', { state: 'detached' }); };
  const shot = async (p: any, n: string, fullPage = true) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${n}.png`), fullPage }); } };
  const rows = async (p: any, n: number) => { const end = Date.now() + 5000; let c = -1; while (Date.now() < end) { c = await p.locator('main tbody tr').count(); if (c === n) return; await p.waitForTimeout(50); } assert.equal(c, n, 'linhas na lista'); };
  const axe = async (p: any): Promise<string[]> => { await p.evaluate(AXE); return p.evaluate("axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] }).then(r => r.violations.map(v => v.id + ' x' + v.nodes.length + ' ' + v.nodes[0].html.slice(0, 110)))"); };
  const pages = (): [string, string][] => [['painel', '/admin'], ['revisoes', '/admin/revisoes'], ['revisao', `/admin/revisoes/${ids['rev']}`], ['conteudo', '/admin/conteudo'], ['avisos', '/admin/avisos'], ['questao-nova', '/admin/questoes/nova'], ['questao-editar', `/admin/questoes/${ids['q']}/editar`], ['aula-editar', `/admin/aulas/${ids['l']}/editar`], ['simulado-editar', `/admin/simulados/${ids['e']}/editar`], ['pacotes', '/admin/pacotes'], ['pacote', '/admin/pacotes/1'], ['importar', '/admin/importar'], ['relatorios', '/admin/relatorios'], ['indicadores', '/admin/indicadores'], ['ia', '/admin/ia'], ['fontes', '/admin/fontes-legais'], ['equipe', '/admin/equipe'], ['auditoria', '/admin/auditoria']];

  for (const [label, w, h] of [['computador', 1280, 900], ['celular', 390, 844], ['celular-pequeno', 320, 640]] as const) {
    it(`todas as telas sem violação de acessibilidade nem rolagem lateral (${label})`, async (t) => {
      if (skip) return t.skip('Playwright/Chromium indisponível');
      const p = await as('superadmin', w, h); const bad: string[] = [];
      for (const [name, url] of pages()) {
        await p.goto(`${s.baseUrl}${url}`); await settle(p); await shot(p, `${label}-${name}`);
        for (const v of await axe(p)) bad.push(`${name}: ${v}`);
        const over = await p.evaluate('document.documentElement.scrollWidth - innerWidth'); if (over > 0) bad.push(`${name}: ${over}px de rolagem lateral`);
      }
      assert.deepEqual(bad, []); assert.deepEqual(p.errors, []); await p.context().close();
    });
  }

  it('filtros de Revisões e Conteúdo mudam a lista na hora (sem recarregar)', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('admin'); await p.goto(`${s.baseUrl}/admin/revisoes`); await settle(p); const all = await p.locator('main tbody tr').count(); assert.ok(all > 3);
    await p.click('main button:has-text("Em revisão")'); await p.waitForURL(/status=in_review/); await rows(p, 1);
    await p.click('main button:has-text("Todas")'); await rows(p, all);
    await p.goto(`${s.baseUrl}/admin/conteudo`); await settle(p); await p.click('main button:has-text("Aulas")'); await p.waitForURL(/entityType=lesson/); await rows(p, one("SELECT COUNT(*) n FROM lessons WHERE status = 'published'").n);
    await p.context().close();
  });

  it('celular: o menu começa fechado, abre, leva à tela, fecha e põe o foco no conteúdo; o endereço dá nome à aba', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('admin', 390, 844); assert.equal(await p.locator('nav').isVisible(), false); await shot(p, 'celular-menu-fechado', false);
    await p.click('button:has-text("Menu")'); assert.equal(await p.getAttribute('.menu-btn', 'aria-expanded'), 'true'); await shot(p, 'celular-menu-aberto', false); assert.deepEqual(await axe(p), []);
    await p.click('nav >> text="Equipe"'); await p.waitForSelector('h1:has-text("Equipe")'); await p.waitForSelector('nav', { state: 'hidden' }); /* fecha logo depois de a tela trocar */ assert.equal(await p.title(), 'Equipe · STUDIUM Painel'); assert.equal(await p.evaluate('document.activeElement.id'), 'conteudo');
    await p.goto(`${s.baseUrl}/admin/questoes/${ids['q']}/editar`); await settle(p); assert.equal(await p.getAttribute('.navlink.on', 'href'), '/admin/revisoes', 'editor pertence a Revisões'); await p.goto(`${s.baseUrl}/admin/auditoria`); await settle(p); assert.equal(await p.locator('[data-label="Ação"]:has-text(".")').count(), 0, 'nenhum código interno cru'); await p.context().close();
    const d = await as('admin'); assert.equal(await d.locator('.menu-btn').isVisible(), false, 'sem botão Menu no computador'); await d.context().close();
  });

  it('editor: 4 → 5 → 4 alternativas; a E correta não some sem querer; salva com 5', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('editor'); await p.click('nav >> text="Nova questão"'); await p.waitForSelector('input[name=option3]'); assert.equal(await p.locator('input[name=option4]').count(), 0);
    await p.click('text=+ Adicionar alternativa E'); await p.fill('input[name=option4]', 'quinta'); await p.click('[aria-label="Alternativa E é a correta"]'); assert.equal(await p.locator('button:has-text("Remover alternativa E")').isDisabled(), true); await p.waitForSelector('text=marque outra antes');
    await p.click('[aria-label="Alternativa A é a correta"]'); await p.click('text=Remover alternativa E'); assert.equal(await p.locator('input[name=option4]').count(), 0); await p.click('text=+ Adicionar alternativa E'); assert.equal(await p.inputValue('input[name=option4]'), '');
    await p.selectOption('select[name=lessonId]', { index: 1 }); await p.fill('textarea[name=prompt]', 'Pergunta com cinco?'); for (let i = 0; i < 5; i++) await p.fill(`input[name=option${i}]`, `opção ${i + 1}`); await p.click('[aria-label="Alternativa E é a correta"]'); await p.fill('textarea[name=explanation]', 'Pelo raciocínio.'); await shot(p, 'editor-cinco');
    await p.click('text=Salvar rascunho'); await p.waitForSelector('h1:has-text("Questão #")'); assert.equal(await p.locator('.options li').count(), 5); assert.match(await p.locator('.options li.correct').innerText(), /opção 5/);
    const d = JSON.parse(one("SELECT data d FROM cms_revisions WHERE data LIKE '%Pergunta com cinco%'").d); assert.deepEqual([d.options.length, d.correct], [5, 4]); assert.deepEqual(p.errors, []); await p.context().close();
  });

  it('editores não perdem trabalho sem avisar; sem alterações, nada é perguntado', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('editor'); const asked: string[] = []; let answer = false; p.on('dialog', (d: any) => { asked.push(d.message()); void (answer ? d.accept() : d.dismiss()); });
    for (const [url, field] of [[`/admin/questoes/${ids['q']}/editar`, 'textarea[name=prompt]'], [`/admin/aulas/${ids['l']}/editar`, 'input[name=title]'], [`/admin/simulados/${ids['e']}/editar`, 'input[name=title]']] as const) {
      asked.length = 0; answer = false; await p.goto(`${s.baseUrl}${url}`); await p.waitForSelector(field); await p.click('nav >> text="Revisões"'); await p.waitForSelector('h1:has-text("Revisões")'); assert.deepEqual(asked, [], `${url}: nada mudou`);
      await p.goto(`${s.baseUrl}${url}`); await p.waitForSelector(field); await p.fill(field, 'texto novo'); await p.click('nav >> text="Revisões"'); assert.equal(asked.length, 1, url); assert.equal(await p.inputValue(field), 'texto novo', 'ficou na tela'); await p.click('text=Cancelar'); assert.equal(asked.length, 2); assert.equal(await p.inputValue(field), 'texto novo');
      answer = true; await p.click('nav >> text="Revisões"'); await p.waitForSelector('h1:has-text("Revisões")'); assert.equal(asked.length, 3);
    }
    asked.length = 0; await p.goto(`${s.baseUrl}/admin/aulas/${ids['l']}/editar`); await p.waitForSelector('input[name=title]'); await p.fill('input[name=title]', 'Perímetro revisto'); await p.click('text=Salvar rascunho'); await p.waitForSelector('h1:has-text("Aula #")'); await p.click('nav >> text="Revisões"'); await p.waitForSelector('h1:has-text("Revisões")'); assert.deepEqual(asked, [], 'depois de salvar não pergunta');
    await p.click('nav >> text="Nova questão"'); await p.waitForSelector('textarea[name=prompt]'); await p.fill('textarea[name=prompt]', 'Só o enunciado'); await p.click('text=Salvar e enviar para revisão'); await p.waitForSelector('[role=alert]'); await p.click('nav >> text="Revisões"'); await p.waitForSelector('h1:has-text("Revisões")'); assert.deepEqual(asked, [], 'envio recusado, mas o rascunho foi salvo: nada a perder'); await p.context().close();
  });

  it('editor de aula: subir, descer e remover blocos mexe no bloco certo', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('editor'); await p.click('nav >> text="Nova aula"'); await p.waitForSelector('textarea[name=body0]'); const texts = async () => { const n = await p.locator('textarea[name^=body]').count(); const r: string[] = []; for (let i = 0; i < n; i++) r.push(await p.inputValue(`textarea[name=body${i}]`)); return r; };
    while ((await texts()).length < 3) await p.click('button:has-text("Texto") >> nth=0', { timeout: 3000 }).catch(() => p.click('button:has-text("bloco") >> nth=-1'));
    for (const [i, x] of ['um', 'dois', 'três'].entries()) await p.fill(`textarea[name=body${i}]`, x);
    await p.click('[aria-label="Descer o bloco 1"]'); assert.deepEqual(await texts(), ['dois', 'um', 'três']); await p.click('[aria-label="Subir o bloco 3"]'); assert.deepEqual(await texts(), ['dois', 'três', 'um']);
    assert.equal(await p.locator('[aria-label="Subir o bloco 1"]').isDisabled(), true); assert.equal(await p.locator('[aria-label="Descer o bloco 3"]').isDisabled(), true); await p.click('[aria-label="Remover o bloco 2"]'); assert.deepEqual(await texts(), ['dois', 'um']); await p.context().close();
  });

  it('painel: mostra primeiro o que precisa de alguém, com link para a lista já filtrada', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    assert.equal(ids['report'], 204); const p = await as('admin'); await settle(p); const tasks = await p.locator('.task').allInnerTexts(); assert.equal(tasks.length, 3, tasks.join('|')); assert.match(tasks[0], /^1\s+questão com aviso de aluno/); assert.match(tasks[1], /^1\s+aguardando revisão/); assert.match(tasks[2], /^1\s+aprovado, falta publicar/);
    await p.click('.task >> nth=1'); await p.waitForURL(/status=in_review/); await settle(p); assert.equal(await p.locator('main tbody tr').count(), 1); await p.context().close();
  });
});
