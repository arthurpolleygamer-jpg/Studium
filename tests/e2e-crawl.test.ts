/**
 * E2E (Chromium): varredura. Abre cada tela, clica em CADA botão, link, aba e opção, e exige que algo aconteça,
 * sem erro de página, sem resposta 4xx/5xx inesperada e sem cair em "não encontrado".
 * Itens repetidos em listas (mesmo texto, mesmo destino sem o número) são clicados 2 vezes, não todas.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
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
const LIST = `(() => [...document.querySelectorAll('a[href], button, [role=tab], input[type=radio], input[type=checkbox], summary')].filter(e => (e.offsetParent !== null || getComputedStyle(e).position === 'fixed') && e.checkVisibility()).map((e, i) => {
  e.setAttribute('data-crawl', i); const t = (e.innerText || e.getAttribute('aria-label') || e.name + '=' + e.value || '').replace(/\\s+/g, ' ').trim();
  const now = e.getAttribute('aria-current') === 'page' || e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-selected') === 'true' || (e.type === 'radio' && e.checked);
  return { i, label: t.slice(0, 60), key: e.tagName + '|' + (e.getAttribute('href') || t).slice(0, 80).replace(/\\d+/g, 'N'), disabled: e.matches(':disabled'), now, here: e.href === location.href };
}))()`;
const SIG = `location.href + '|' + scrollY + '|' + (document.activeElement ? document.activeElement.id + document.activeElement.name : '') + '|' + [...document.querySelectorAll('input,textarea,select')].map(e => e.value + e.checked).join() + '|' + document.body.innerHTML`;

describe('varredura: todo botão e link faz alguma coisa', { timeout: 900_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let backups: string; let skip = false; const ids: Record<string, number> = {}; const C: Record<string, Client> = {};
  const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any;
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir(); backups = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out, backupDir: backups });
    for (const r of ['editor', 'reviewer', 'admin', 'superadmin', 'student'] as Role[]) { const c = C[r] = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201); s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`); }
    ids['lesson'] = one('SELECT id FROM lessons ORDER BY id LIMIT 1').id; const topic = one('SELECT topic_id t FROM lessons WHERE id = ?', ids['lesson']).t; const qs = (s.db.prepare('SELECT id FROM questions ORDER BY id LIMIT 5').all() as any[]).map((r) => r.id);
    const pk = await C['editor']!.raw('POST', '/api/admin/packages', { body: await examplePackage(), headers: { 'Content-Type': 'application/zip', 'X-Filename': 'exemplo.studium' } }); assert.equal(pk.status, 201);
    const up = await C['editor']!.raw('POST', `/api/admin/sources?title=Material&subjectId=1&rights=own`.replace('subjectId=1', `subjectId=${(s.db.prepare('SELECT MIN(id) i FROM subjects').get() as { i: number }).i}`), { body: new TextEncoder().encode('# Lista\n\nUm parágrafo de conteúdo com tamanho suficiente para virar um trecho.\n\nQUESTÃO 1\nQuanto?\nA) um\nB) dois\nC) três\nD) quatro\nGabarito: B\n'), headers: { 'Content-Type': 'text/markdown', 'X-Filename': 'lista.md' } }); assert.equal(up.status, 201);
    const mk = async (entityType: string, data: object) => { const r = await C['editor']!.post('/api/admin/revisions', { entityType, entityId: null, data }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.revision.id as number; };
    const q = (prompt: string) => ({ lessonId: ids['lesson'], prompt, options: ['1', '2', '3', '4', '5'], correct: 3, explanation: 'Porque sim.', difficulty: 'medio', source: 'autoral' });
    const exam = { goalId: one('SELECT id FROM goals LIMIT 1').id, title: 'Simulado varredura', description: 'Curto', durationMinutes: 30, questionIds: qs };
    const submit = (id: number) => C['editor']!.post(`/api/admin/revisions/${id}/submit`); const approve = (id: number) => C['reviewer']!.post(`/api/admin/revisions/${id}/approve`);
    ids['draft'] = await mk('question', q('Rascunho?')); ids['l'] = await mk('lesson', { topicId: topic, title: 'Aula rascunho', summary: 'R.', xpReward: 20, blocks: [{ kind: 'text', body: 'Um' }, { kind: 'text', body: 'Dois' }] }); ids['e'] = await mk('exam', { ...exam, title: 'Rascunho de simulado' });
    ids['rev'] = await mk('question', q('Em revisão?')); await submit(ids['rev']!); ids['ok'] = await mk('question', q('Aprovada?')); await submit(ids['ok']!); await approve(ids['ok']!);
    ids['exam'] = Number(s.db.prepare("INSERT INTO exams (title, description, duration_minutes, status) VALUES ('Simulado varredura', 'Curto', 30, 'published')").run().lastInsertRowid); qs.forEach((x, i) => s.db.prepare('INSERT INTO exam_questions (exam_id, question_id, position) VALUES (?, ?, ?)').run(ids['exam']!, x, i));
    const st = C['student']!; await st.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); const att = (await st.post(`/api/lessons/${ids['lesson']}/attempts`)).body;
    for (const x of att.questions) await st.post(`/api/attempts/${att.attemptId}/answers`, { questionId: x.id, position: 0 }); await st.post(`/api/attempts/${att.attemptId}/finish`);
    await st.post(`/api/questions/${att.questions[0].id}/reports`, { reason: 'typo', note: 'x' });
  });
  after(async () => { await browser?.close(); await s?.close(); for (const d of [out, backups]) if (d) fs.rmSync(d, { recursive: true, force: true }); });

  async function crawl(who: string | null, urls: string[], opts: { width?: number; open?: (p: any) => Promise<void>; expected?: RegExp } = {}): Promise<{ problems: string[]; clicked: number; disabled: string[] }> {
    const problems: string[] = []; const disabled = new Set<string>(); let clicked = 0; const seen = new Map<string, number>();
    const ctx = await browser.newContext({ viewport: { width: opts.width ?? 390, height: 844 }, locale: 'pt-BR', bypassCSP: true, acceptDownloads: true });
    const cookies = async () => { if (who === null) return; const c = await ctx.request.post(`${s.baseUrl}/api/auth/login`, { data: { email: `${who}@t.com`, password: PASS } }); assert.equal(c.status(), 200); };
    await cookies(); let p: any; let ev: string[] = []; let err: string[] = [];
    const fresh = async () => { await p?.close(); p = await ctx.newPage();
      p.on('dialog', (d: any) => { ev.push('dialog'); void d.accept().catch(() => {}); }); p.on('download', () => ev.push('download')); p.on('popup', (x: any) => { ev.push('popup'); void x.close(); });
      p.on('filechooser', () => ev.push('filechooser')); p.on('pageerror', (e: Error) => err.push(`erro de página: ${e.message}`)); p.on('request', (r: any) => { if (r.url().includes('/api/')) ev.push('api'); });
      p.on('response', (r: any) => { if (r.status() >= 400 && !r.url().endsWith('/api/auth/me')) err.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); }); };
    // Cada visita parte do mesmo estado: o clique anterior pode ter enviado, entregue ou respondido.
    const visit = async (url: string) => { await fresh(); for (const k of ['draft', 'l', 'e']) s.db.prepare("UPDATE cms_revisions SET status = 'draft' WHERE id = ?").run(ids[k]!); s.db.exec("UPDATE review_items SET due_date = '2020-01-01'; DELETE FROM attempts WHERE kind = 'lesson' AND finished_at IS NULL"); if (who !== null && (await ctx.request.get(`${s.baseUrl}/api/auth/me`)).status() !== 200) await cookies();
      await p.goto(s.baseUrl + url); await p.waitForSelector('main h1, main .display, main .prompt, main form'); if (opts.open) await opts.open(p); await p.waitForFunction(() => !(globalThis as any).document.querySelector('.loading'), null, { timeout: 8000 }); await p.waitForTimeout(120); };
    for (const url of urls) {
      err = []; await visit(url); for (const e of err) problems.push(`${url} ao abrir: ${e}`);
      const body = await p.locator('body').innerText(); if (/não encontrad|algo deu errado/i.test(body)) problems.push(`${url}: tela de erro`);
      const items = await p.evaluate(LIST) as any[];
      for (const it of items) {
        if (it.disabled) { disabled.add(`${url} · ${it.label}`); continue; }
        if (it.now || it.here) continue; const n = seen.get(it.key) ?? 0; if (n >= 2) continue; seen.set(it.key, n + 1);
        await visit(url); const again = (await p.evaluate(LIST) as any[]).filter((x) => x.key === it.key && !x.disabled && !x.now); if (!again.length) continue; // o clique anterior já mudou esta tela
        const pick = again[Math.min(n, again.length - 1)]; await p.evaluate('new Promise(r => { document.querySelectorAll("*").length; r(1) })'); const before = await p.evaluate(SIG); ev = []; err = [];
        try { const el = p.locator(`[data-crawl="${pick.i}"]`); if (/^Pular para o conteúdo/.test(it.label)) { await el.focus(); await p.keyboard.press('Enter'); } else await el.click({ timeout: 4000 }); } catch (e) { problems.push(`${url} · "${it.label}": não dá para clicar (${String(e).split('\n').find((l) => /intercepts|outside|not visible/.test(l))?.trim().slice(0, 140) ?? String(e).slice(0, 90)})`); continue; }
        clicked++; let changed = false; for (let k = 0; k < 14 && !changed; k++) { await p.waitForTimeout(80); changed = ev.length > 0 || p.isClosed() || (await p.evaluate(SIG).catch(() => 'nav')) !== before; }
        await p.waitForTimeout(150); const txt = await p.locator('body').innerText().catch(() => '');
        if (!changed) problems.push(`${url} · "${it.label}": nada acontece`);
        if (/página não encontrada|esse endereço não existe|algo deu errado/i.test(txt)) problems.push(`${url} · "${it.label}": leva a tela de erro (${new URL(p.url()).pathname})`);
        for (const e of new Set(err)) if (!(opts.expected?.test(`${it.label}: ${e}`))) problems.push(`${url} · "${it.label}": ${e}`);
      }
    }
    await ctx.close(); return { problems, clicked, disabled: [...disabled] };
  }
  const report = (t: any, r: { problems: string[]; clicked: number; disabled: string[] }, min: number) => {
    t.diagnostic(`${r.clicked} cliques; desativados: ${r.disabled.join(' | ') || 'nenhum'}`); if (process.env['CRAWL_LOG']) fs.appendFileSync(process.env['CRAWL_LOG'], `\n## ${t.name}: ${r.clicked} cliques\n${r.problems.join('\n')}\n[desativados]\n${r.disabled.join('\n')}\n`);
    assert.ok(r.clicked >= min, `só ${r.clicked} cliques`); assert.deepEqual(r.problems, []);
  };
  const STUDENT = () => ['/hoje', '/trilha', '/materias', '/disciplina/matematica', '/revisar', '/simulados', '/perfil', '/perfil/estatisticas', '/perfil/plano', '/perfil/sobre-ia', '/perfil/configuracoes', '/perfil/excluir-conta', `/licao/${ids['lesson']}`, `/licao/${ids['lesson']}/resumo`, `/licao/${ids['lesson']}/questoes`];
  const ADMIN = () => ['/admin', '/admin/revisoes', `/admin/revisoes/${ids['draft']}`, `/admin/revisoes/${ids['rev']}`, `/admin/revisoes/${ids['ok']}`, '/admin/conteudo', '/admin/avisos', '/admin/questoes/nova', `/admin/questoes/${ids['draft']}/editar`, '/admin/aulas/nova', `/admin/aulas/${ids['l']}/editar`, '/admin/simulados/novo', `/admin/simulados/${ids['e']}/editar`, '/admin/materiais', '/admin/materiais/1', '/admin/dicionario', '/admin/pacotes', '/admin/pacotes/1', '/admin/importar', '/admin/relatorios', '/admin/indicadores', '/admin/ia', '/admin/fontes-legais', '/admin/equipe', '/admin/auditoria'];

  it('visitante: boas-vindas, criar conta e entrar', async (t) => { if (skip) return t.skip('Playwright/Chromium indisponível');
    const a = await crawl(null, ['/']); const b = await crawl(null, ['/'], { open: (p) => p.click('button:has-text("Já tenho conta")') }); const c = await crawl(null, ['/admin']);
    report(t, { problems: [...a.problems, ...b.problems, ...c.problems], clicked: a.clicked + b.clicked + c.clicked, disabled: [] }, 5); });
  it('estudante no celular', async (t) => { if (skip) return t.skip('Playwright/Chromium indisponível'); report(t, await crawl('student', STUDENT()), 40); });
  it('estudante no computador', async (t) => { if (skip) return t.skip('Playwright/Chromium indisponível'); report(t, await crawl('student', STUDENT(), { width: 1200 }), 40); });
  it('atalhos do ícone instalado (manifesto) abrem telas de verdade', async (t) => { if (skip) return t.skip('Playwright/Chromium indisponível');
    const m = await (await fetch(`${s.baseUrl}/manifest.webmanifest`)).json() as any; const urls = [m.start_url, ...m.shortcuts.map((x: any) => x.url)]; assert.equal(urls.length, 3);
    const ctx = await browser.newContext(); await ctx.request.post(`${s.baseUrl}/api/auth/login`, { data: { email: 'student@t.com', password: PASS } }); const p = await ctx.newPage();
    for (const [u, h] of urls.map((x: string, i: number) => [x, ['Hoje', 'Revisão', 'Trilha'][i]])) { await p.goto(s.baseUrl + u); await p.waitForSelector(`h1:has-text("${h}")`, { timeout: 8000 }); } await ctx.close(); });
  it('estados internos: lição, revisão, relato, simulado, resultado, configurações e objetivo inicial', async (t) => { if (skip) return t.skip('Playwright/Chromium indisponível');
    const quiz = `/licao/${ids['lesson']}/questoes`; const sum = { problems: [] as string[], clicked: 0, disabled: [] as string[] };
    const add = async (name: string, who: string, url: string, open: (p: any) => Promise<void>, min: number) => { const r = await crawl(who, [url], { open }); sum.clicked += r.clicked; sum.problems.push(...r.problems.map((x) => `[${name}] ${x}`), ...(r.clicked < min ? [`[${name}] só ${r.clicked} cliques`] : [])); sum.disabled.push(...r.disabled.map((x) => `[${name}] ${x}`)); };
    const pick = async (p: any) => { await p.click('.opt >> nth=1'); await p.click('button:has-text("Verificar")'); await p.waitForSelector('.sheet-btn'); await p.waitForTimeout(500); };
    const exam = (go: (p: any) => Promise<void>) => async (p: any) => { await p.click('button:has-text("Começar"), button:has-text("Fazer de novo")'); if (go === ask) return; await p.click('text=Começar agora'); await p.waitForSelector('.exam-foot'); await go(p); }; const ask = async () => {};
    const noExam = () => { s.db.exec('DELETE FROM attempts WHERE kind = \'exam\';'); };
    await add('alternativa escolhida', 'student', quiz, (p) => p.click('.opt >> nth=0'), 4);
    await add('resposta conferida', 'student', quiz, pick, 3); await add('relatar', 'student', quiz, async (p) => { await pick(p); await p.click('text=Reportar problema'); }, 5); await add('revisão respondida', 'student', '/revisar', pick, 3);
    const wipe = (f: (p: any) => Promise<void>) => async (p: any) => { noExam(); await p.reload(); await p.waitForSelector('button:has-text("Começar")'); await f(p); };
    await add('simulado: confirmar', 'student', '/simulados', wipe(exam(ask)), 2); await add('simulado: 1ª questão', 'student', '/simulados', wipe(exam(async () => {})), 6);
    await add('simulado: mapa', 'student', '/simulados', wipe(exam(async (p) => { for (let i = 0; i < 4; i++) await p.click('text=Próxima'); await p.click('.exam-foot .btn-primary'); await p.waitForSelector('.exam-map'); })), 3);
    await add('simulado: resultado', 'student', '/simulados', wipe(exam(async (p) => { await p.click('.opt >> nth=0'); await p.waitForTimeout(300); for (let i = 0; i < 4; i++) await p.click('text=Próxima'); await p.click('.exam-foot .btn-primary'); await p.click('text=Entregar prova'); await p.waitForSelector('h1:has-text("corretas")'); })), 1);
    await add('configurações alteradas', 'student', '/perfil/configuracoes', async (p) => { await p.fill('input[name=name]', `Nome ${Date.now()}`); }, 5);
    const nova = new Client(s.baseUrl); await nova.post('/api/auth/register', { name: 'Nova', email: 'nova@t.com', password: PASS }); const reset = () => s.db.exec("DELETE FROM user_goals WHERE user_id = (SELECT id FROM users WHERE email = 'nova@t.com')");
    const start = async (p: any) => { reset(); await p.reload(); await p.waitForSelector('h1:has-text("objetivo")'); }; await add('objetivo', 'nova', '/', start, 2);
    await add('data da prova', 'nova', '/', async (p) => { await start(p); await p.check('input[name=goal][value=enem]'); await p.click('button:has-text("Continuar")'); await p.waitForSelector('h1:has-text("Quando")'); }, 2);
    report(t, sum, 40); });
  for (const who of ['editor', 'reviewer', 'superadmin']) it(`painel: ${who}`, async (t) => { if (skip) return t.skip('Playwright/Chromium indisponível');
    const no = who === 'superadmin' ? [] : ['/admin/ia', '/admin/equipe', '/admin/auditoria', '/admin/indicadores']; const skipEdit = who === 'reviewer' ? /nova|novo|editar|importar/ : /^$/;
    report(t, await crawl(who, ADMIN().filter((u) => !no.includes(u) && !skipEdit.test(u)), { width: 1280, expected: /^Salvar e enviar para revisão: 422 / }), 20); }); // formulário vazio: a recusa com explicação é o certo
});
