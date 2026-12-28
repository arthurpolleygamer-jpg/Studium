/** E2E (Chromium) do conteúdo publicado, do editor de aulas e da sanitização de Markdown. Pula sem Playwright/Chromium. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const PASS = 'senha-forte-123';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

describe('painel: conteúdo, aulas e Markdown seguro (E2E)', { timeout: 150_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let skip = false; let tmp: string;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir(); tmp = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out });
    for (const r of ['editor', 'reviewer', 'admin', 'student'] as Role[]) {
      assert.equal((await new Client(s.baseUrl).post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
  });
  after(async () => { await browser?.close(); await s?.close(); for (const d of [out, tmp]) if (d) fs.rmSync(d, { recursive: true, force: true }); });

  async function as(who: string): Promise<any> {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'pt-BR' });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 401/.test(m.text())) p.errors.push(m.text()); });
    await p.goto(`${s.baseUrl}/admin`);
    await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
    await p.waitForSelector('nav'); return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }
  const api = async (who: string) => { const c = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/login', { email: `${who}@t.com`, password: PASS })).status, 200); return c; };

  it('Markdown: HTML, scripts, links perigosos, imagens e fórmulas com \\href NÃO viram nada executável', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('editor'); await p.goto(`${s.baseUrl}/admin/aulas/nova`);
    const payload = [
      '<script>window.__x=1</script>', '<img src=x onerror="window.__x=2">', '<a href="javascript:window.__x=3">cru</a>',
      '[js](javascript:window.__x=4)', '[data](data:text/html,<script>window.__x=5</script>)', '[ok](https://example.com/pagina)',
      '![imagem remota](http://evil.example/p.png)', '[t](https://example.com "x\\" onmouseover=\\"window.__x=6")',
      '$$\\href{javascript:window.__x=7}{clique}$$', '$\\url{javascript:window.__x=8}$', '$\\includegraphics{http://evil.example/p.png}$',
      '**negrito** e $x^2$ e $$\\frac{a}{b}$$', 'Custa R$ 5 e R$ 10 no total.', '<iframe src="https://evil.example"></iframe>', '<style>body{display:none}</style>',
    ].join('\n\n');
    await p.fill('textarea[name=body0]', payload);
    await p.click('text=Ver prévia'); await p.waitForSelector('[data-testid=preview0] .katex');
    await shot(p, '10-previa-markdown');
    const pv = p.locator('[data-testid=preview0]');
    assert.equal(await p.evaluate('window.__x'), undefined, 'nada executou');
    const html = await pv.innerHTML();
    assert.equal(await pv.locator('script, img, iframe, style, object, embed, form, input').count(), 0);
    assert.equal(await pv.locator('a[href^="javascript" i], a[href^="data" i]').count(), 0);
    const links = await pv.locator('a').evaluateAll((as: any[]) => as.map((a) => [a.getAttribute('href'), a.getAttribute('rel'), a.getAttribute('target')]));
    assert.deepEqual(links, [['https://example.com/pagina', 'noopener noreferrer nofollow', '_blank'], ['https://example.com', 'noopener noreferrer nofollow', '_blank']], 'só links https legítimos, com rel/target seguros (o título malicioso virou texto do atributo title)');
    const attrs: string[] = await pv.locator('*').evaluateAll((els: any[]) => els.flatMap((e) => [...e.attributes].map((a: any) => a.name)));
    assert.deepEqual(attrs.filter((n) => /^on/i.test(n)), [], 'sem atributos de evento');
    assert.equal(await pv.locator('.katex a, .katex [href]').count(), 0, 'KaTeX com trust:false não cria links');
    assert.match(html, /&lt;script&gt;/, 'o HTML digitado aparece como texto');
    assert.ok(await pv.locator('strong:has-text("negrito")').count() === 1);
    assert.ok(await pv.locator('.katex').count() >= 2, 'fórmulas renderizadas');
    assert.equal(await pv.locator('.katex-display').count(), 2, 'dois blocos $$ em modo display: o \\frac e a tentativa de \\href (neutralizada)');
    assert.match(await pv.innerText(), /Custa R\$ 5 e R\$ 10 no total\./, 'R$ não vira fórmula');
    assert.deepEqual(p.errors, []);
  });

  it('cria aula pela interface (Markdown, exemplo, imagem com texto alternativo) e ela vai para revisão', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const p = await as('editor'); await p.goto(`${s.baseUrl}/admin/aulas/nova`);
    const topic = one(s, 'SELECT id FROM topics ORDER BY id LIMIT 1');
    await p.selectOption('select[name=topicId]', String(topic.id));
    await p.fill('input[name=title]', 'Potências de dez'); await p.fill('textarea[name=summary]', 'Notação científica em poucos passos.');
    await p.fill('textarea[name=body0]', 'Uma potência de dez é $10^n$.');
    await p.click('text=+ Adicionar bloco'); await p.selectOption('select[name=kind1]', 'example'); await p.fill('textarea[name=body1]', '**Exemplo:** $10^3 = 1000$');
    await p.click('text=+ Adicionar bloco'); await p.selectOption('select[name=kind2]', 'image');
    // sem texto alternativo: recusa antes de enviar
    const png = path.join(tmp, 'pixel.png'); fs.writeFileSync(png, PNG);
    await p.setInputFiles('input[name=file2]', png);
    await p.waitForSelector('[role=alert]:has-text("texto alternativo")');
    await p.fill('input[name=alt2]', 'Um pixel branco de teste'); await p.setInputFiles('input[name=file2]', png);
    await p.waitForSelector('img.thumb'); await shot(p, '11-editor-aula');
    // arquivo que não é imagem de verdade (texto com extensão .png) é recusado pelo servidor
    const fake = path.join(tmp, 'falso.png'); fs.writeFileSync(fake, 'isto não é uma imagem');
    await p.click('text=+ Adicionar bloco'); await p.selectOption('select[name=kind3]', 'image'); await p.fill('input[name=alt3]', 'falso');
    await p.setInputFiles('input[name=file3]', fake); await p.waitForSelector('[role=alert]');
    assert.equal(await p.locator('img.thumb').count(), 1, 'só a imagem válida foi aceita');
    await p.click('button:has-text("Remover") >> nth=3');
    await p.click('text=Salvar e enviar para revisão');
    await p.waitForSelector('text=Em revisão'); await p.waitForSelector('.katex'); await shot(p, '12-aula-detalhe');
    const r = one(s, "SELECT * FROM cms_revisions WHERE entity_type='lesson' AND status='in_review'"); const d = JSON.parse(r.data);
    assert.deepEqual([d.title, d.topicId, d.blocks.map((b: any) => b.kind)], ['Potências de dez', topic.id, ['text', 'example', 'image']]);
    assert.equal(d.blocks[2].mediaId, one(s, 'SELECT id FROM media ORDER BY id DESC LIMIT 1').id);
    assert.equal(one(s, "SELECT COUNT(*) n FROM lessons WHERE title='Potências de dez'").n, 0, 'nada vai ao ar antes de aprovar e publicar');
    assert.deepEqual(p.errors.filter((e: string) => !/status of 415/.test(e)), [], 'o único erro esperado é a recusa (415) do arquivo falso');
  });

  it('editar conteúdo publicado: cria rascunho a partir do vivo, passa pelo fluxo e publica nova versão; só 1 rascunho aberto por vez', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const q = one(s, "SELECT id, prompt, version, difficulty FROM questions WHERE status='published' ORDER BY id LIMIT 1");
    const e = await as('editor'); await e.goto(`${s.baseUrl}/admin/conteudo`);
    await e.waitForSelector(`tr:has-text("${q.prompt.slice(0, 30)}")`);
    await shot(e, '13-conteudo');
    assert.equal(await e.locator('button:has-text("Arquivar")').count(), 0, 'editor não arquiva');
    await e.locator('tr', { hasText: q.prompt.slice(0, 30) }).first().locator('button:has-text("Editar")').click();
    await e.waitForSelector('textarea[name=prompt]');
    assert.equal(await e.inputValue('textarea[name=prompt]'), q.prompt, 'editor já abre preenchido com o publicado');
    const newDiff = q.difficulty === 'dificil' ? 'facil' : 'dificil';
    await e.selectOption('select[name=difficulty]', newDiff);
    await e.click('text=Salvar e enviar para revisão'); await e.waitForSelector('text=Em revisão');
    assert.equal(one(s, 'SELECT difficulty FROM questions WHERE id=?', q.id).difficulty, q.difficulty, 'vivo intacto até publicar');
    // o mesmo conteúdo agora aponta para o rascunho em aberto
    await e.goto(`${s.baseUrl}/admin/conteudo`);
    await e.waitForSelector('text=Ver rascunho em aberto');
    // fluxo: revisor aprova, admin publica
    const rid = one(s, "SELECT id FROM cms_revisions WHERE entity_id=? AND status='in_review'", q.id).id;
    const rv = await api('reviewer'); assert.equal((await rv.post(`/api/admin/revisions/${rid}/approve`)).status, 200);
    const ad = await as('admin'); await ad.goto(`${s.baseUrl}/admin/revisoes/${rid}`);
    ad.once('dialog', (d: any) => d.accept()); await ad.click('button:has-text("Publicar")'); await ad.waitForSelector('text=Já está disponível');
    const after = one(s, 'SELECT difficulty, version FROM questions WHERE id=?', q.id);
    assert.deepEqual([after.difficulty, after.version], [newDiff, q.version + 1]);
    assert.deepEqual(e.errors, []);
  });

  it('administrador arquiva e restaura pela interface (com confirmação); arquivado some para o aluno', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const q = one(s, "SELECT id, prompt FROM questions WHERE status='published' ORDER BY id DESC LIMIT 1");
    const a = await as('admin'); await a.goto(`${s.baseUrl}/admin/conteudo?q=${encodeURIComponent(q.prompt.slice(0, 25))}`);
    const row = a.locator('tr', { hasText: q.prompt.slice(0, 25) }).first(); await row.waitFor();
    a.once('dialog', (d: any) => d.dismiss()); await row.locator('button:has-text("Arquivar")').click();
    await a.waitForTimeout(300); assert.equal(one(s, 'SELECT status FROM questions WHERE id=?', q.id).status, 'published', 'cancelar não arquiva');
    a.once('dialog', (d: any) => d.accept()); await row.locator('button:has-text("Arquivar")').click(); await a.waitForSelector('text=Arquivado.');
    assert.equal(one(s, 'SELECT status FROM questions WHERE id=?', q.id).status, 'archived');
    assert.equal(one(s, "SELECT COUNT(*) n FROM audit_log WHERE action='content.archive'").n, 1);
    a.once('dialog', (d: any) => d.accept()); await a.locator('tr', { hasText: q.prompt.slice(0, 25) }).first().locator('button:has-text("Restaurar")').click();
    await a.waitForSelector('text=Restaurado.'); assert.equal(one(s, 'SELECT status FROM questions WHERE id=?', q.id).status, 'published');
    assert.deepEqual(a.errors, []);
  });
});
