/** E2E (Chromium): importação, equipe, relatórios, auditoria e backups. Pula sem Playwright/Chromium. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, tempDir, type TestServer, insertAnswer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const PASS = 'senha-forte-123';
const HEAD = 'lesson_id;prompt;option_a;option_b;option_c;option_d;correct;explanation;difficulty;source';

describe('painel: importação, equipe, relatórios, auditoria e backups (E2E)', { timeout: 150_000 }, () => {
  let s: TestServer; let browser: any; let out: string; let tmp: string; let backups: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir(); tmp = tempDir(); backups = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out, backupDir: backups });
    for (const r of ['editor', 'reviewer', 'admin', 'superadmin'] as Role[]) {
      assert.equal((await new Client(s.baseUrl).post('/api/auth/register', { name: `Pessoa ${r}`, email: `${r}@t.com`, password: PASS })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
  });
  after(async () => { await browser?.close(); await s?.close(); for (const d of [out, tmp, backups]) if (d) fs.rmSync(d, { recursive: true, force: true }); });

  async function as(who: string, pass = PASS): Promise<any> {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'pt-BR', acceptDownloads: true });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 401/.test(m.text())) p.errors.push(m.text()); });
    await p.goto(`${s.baseUrl}/admin`);
    await p.fill('input[name=email]', `${who}@t.com`); await p.fill('input[name=password]', pass); await p.click('button[type=submit]');
    await p.waitForSelector('nav'); return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }
  const csv = (name: string, rows: string[]) => { const f = path.join(tmp, name); fs.writeFileSync(f, [HEAD, ...rows].join('\n')); return f; };

  it('importação: simula, mostra problemas por linha, só libera a confirmação sem erros e cria apenas rascunhos', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const lesson = one(s, 'SELECT id FROM lessons ORDER BY id LIMIT 1').id;
    const good = (p: string) => `${lesson};${p};a;b;c;d;B;Porque sim.;facil;autoral`;
    const e = await as('editor'); await e.goto(`${s.baseUrl}/admin/importar`);
    // arquivo com 1 linha ruim
    await e.setInputFiles('input[name=file]', csv('ruim.csv', [good('Primeira pergunta?'), `${lesson};Segunda?;a;b;c;d;Z;Explica.;facil;autoral`, `99999;Terceira?;a;b;c;d;A;Explica.;facil;autoral`]));
    await e.click('text=Simular importação'); await e.waitForSelector('text=problema(s)'); await shot(e, '20-import-problemas');
    const rows = await e.locator('table tbody tr').allInnerTexts();
    assert.ok(rows.some((r: string) => /^3\s+correct/.test(r)) && rows.some((r: string) => /^4\s+lesson_id/.test(r)), rows.join('|'));
    assert.equal(await e.locator('button:has-text("Confirmar")').count(), 0, 'sem confirmar enquanto houver problema');
    assert.equal(one(s, "SELECT COUNT(*) n FROM cms_revisions WHERE status='draft'").n, 0);
    // arquivo bom
    await e.setInputFiles('input[name=file]', csv('bom.csv', [good('Pergunta nova um?'), good('Pergunta nova dois?')]));
    await e.click('text=Simular importação'); await e.waitForSelector('text=Tudo certo: 2');
    assert.equal(one(s, "SELECT COUNT(*) n FROM cms_revisions WHERE status='draft'").n, 0, 'simular não grava');
    await e.click('button:has-text("Confirmar e criar 2")'); await e.waitForSelector('text=Importado: 2 rascunho');
    assert.equal(one(s, "SELECT COUNT(*) n FROM cms_revisions WHERE status='draft' AND import_batch_id IS NOT NULL").n, 2);
    assert.equal(one(s, "SELECT COUNT(*) n FROM questions WHERE prompt LIKE 'Pergunta nova%'").n, 0, 'nada no ar');
    // reimportar o mesmo arquivo: duplicados
    await e.setInputFiles('input[name=file]', csv('repetido.csv', [good('Pergunta nova um?')]));
    await e.click('text=Simular importação'); await e.waitForSelector('text=Já existe');
    assert.deepEqual(e.errors, []);
  });

  it('exportação baixa um CSV com BOM e cabeçalho; revisor exporta mas não vê importação', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const r = await as('reviewer'); await r.goto(`${s.baseUrl}/admin/importar`);
    assert.equal(await r.locator('text=Simular importação').count(), 0);
    const [dl] = await Promise.all([r.waitForEvent('download'), r.click('a:has-text("Publicadas")')]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    assert.ok(text.startsWith('﻿'));
    assert.match(text.split('\r\n')[0]!, /^﻿id;status;version;lesson_id;prompt/);
    assert.equal(text.trim().split('\r\n').length - 1, one(s, "SELECT COUNT(*) n FROM questions WHERE status='published'").n);
  });

  it('equipe: criar mostra a senha temporária uma vez; ela funciona; redefinir, desativar e limites de papel', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const a = await as('admin'); await a.goto(`${s.baseUrl}/admin/equipe`);
    await a.fill('input[name=name]', 'Maria Revisora'); await a.fill('input[name=email]', 'maria@t.com'); await a.selectOption('select[name=role]', 'reviewer');
    assert.equal(await a.locator('select[name=role] option[value=superadmin]').count(), 0, 'admin não concede superadmin');
    await a.click('text=Criar e gerar senha temporária'); await a.waitForSelector('[data-testid=temp-password]'); await shot(a, '21-equipe-senha');
    const temp = await a.locator('[data-testid=temp-password]').innerText();
    assert.ok(temp.length >= 12);
    assert.equal(one(s, "SELECT must_change_password m FROM users WHERE email='maria@t.com'").m, 1);
    assert.equal(one(s, "SELECT COUNT(*) n FROM audit_log WHERE detail LIKE ?", `%${temp}%`).n, 0, 'senha nunca vai para a auditoria');
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'maria@t.com', password: temp })).status, 200);
    await a.click('text=Já anotei'); assert.equal(await a.locator('[data-testid=temp-password]').count(), 0, 'some depois de anotada');
    await a.reload(); await a.waitForSelector('text=Maria Revisora');
    assert.equal(await a.locator('[data-testid=temp-password]').count(), 0, 'não reaparece ao recarregar');
    // redefinir: a senha antiga deixa de funcionar
    const row = a.locator('tr', { hasText: 'maria@t.com' });
    a.once('dialog', (d: any) => d.accept()); await row.locator('button:has-text("Nova senha")').click(); await a.waitForSelector('[data-testid=temp-password]');
    const temp2 = await a.locator('[data-testid=temp-password]').innerText();
    assert.notEqual(temp2, temp);
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'maria@t.com', password: temp })).status, 401);
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'maria@t.com', password: temp2 })).status, 200);
    // desativar (cancelar não faz nada; confirmar bloqueia o login)
    a.once('dialog', (d: any) => d.dismiss()); await row.locator('button:has-text("Desativar")').click();
    assert.equal(one(s, "SELECT active a FROM users WHERE email='maria@t.com'").a, 1);
    a.once('dialog', (d: any) => d.accept()); await row.locator('button:has-text("Desativar")').click(); await a.waitForSelector('tr:has-text("maria@t.com") >> text=Desativado');
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'maria@t.com', password: temp2 })).status, 403, 'conta desativada não entra (account_disabled)');
    // limites: sem botões sobre superadmin nem sobre si mesmo; papéis oferecidos respeitam a matriz
    assert.equal(await a.locator('tr:has-text("superadmin@t.com") button').count(), 0);
    assert.equal(await a.locator('tr:has-text("admin@t.com") button').count(), 0);
    assert.equal(await a.locator('tr:has-text("editor@t.com") select option[value=superadmin]').count(), 0);
    assert.deepEqual(a.errors, []);
  });

  it('equipe: quem não tem permissão não vê o menu e a página recusa; professor recebe disciplinas', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const e = await as('editor');
    for (const label of ['Equipe', 'Auditoria e backups']) assert.equal(await e.locator(`nav >> text="${label}"`).count(), 0, label);
    await e.goto(`${s.baseUrl}/admin/equipe`); await e.waitForSelector('text=Sem permissão');
    assert.equal((await e.request.get(`${s.baseUrl}/api/admin/users`)).status(), 403);
    // professor + disciplinas
    const sa = await as('superadmin'); await sa.goto(`${s.baseUrl}/admin/equipe`);
    await sa.fill('input[name=name]', 'Paulo Professor'); await sa.fill('input[name=email]', 'paulo@t.com'); await sa.selectOption('select[name=role]', 'teacher');
    await sa.click('text=Criar e gerar senha temporária'); await sa.waitForSelector('[data-testid=temp-password]');
    await sa.locator('tr', { hasText: 'paulo@t.com' }).locator('button:has-text("Disciplinas")').click();
    const first = sa.locator('.panel label.check >> nth=0'); const name = (await first.innerText()).trim(); await first.locator('input').check();
    await sa.click('button:has-text("Salvar")'); await sa.waitForSelector('text=Disciplinas de', { state: 'detached' });
    const pid = one(s, "SELECT id FROM users WHERE email='paulo@t.com'").id;
    assert.deepEqual((s.db.prepare('SELECT s.name FROM teacher_subjects ts JOIN subjects s ON s.id=ts.subject_id WHERE ts.user_id=?').all(pid) as any[]).map((r) => r.name), [name]);
  });

  it('relatórios: "sem dados" abaixo da coorte mínima e percentual quando atinge', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const q = one(s, "SELECT q.id, l.topic_id, q.difficulty FROM questions q JOIN lessons l ON l.id=q.lesson_id WHERE q.status='published' ORDER BY q.id LIMIT 1");
    for (let u = 0; u < 10; u++) {
      const uid = Number(s.db.prepare("INSERT INTO users (email,name,password_hash) VALUES (?,?, 'h')").run(`aluno${u}@x.co`, `A${u}`).lastInsertRowid);
      insertAnswer(s.db, { userId: uid, questionId: q.id, correct: u < 3, day: '2026-12-01' });
    }
    const a = await as('admin'); await a.goto(`${s.baseUrl}/admin/relatorios`); await a.waitForSelector('text=Uso das questões'); await shot(a, '22-relatorios');
    assert.match(await a.locator(`tr:has(td:text-is("${q.id}"))`).first().innerText(), /10\s+10\s+30%/);
    const other = a.locator('tbody tr', { hasText: 'sem dados' }).first(); assert.ok(await other.count() === 1, 'questões sem coorte mostram "sem dados"');
    assert.doesNotMatch(await a.locator('main').innerText(), /aluno\d@x\.co|A\d\b/, 'nenhum dado individual na tela');
    assert.deepEqual(a.errors, []);
  });

  it('auditoria e backups: admin cria backup pela tela; aparece na lista e no registro; editor sem acesso', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    const a = await as('admin'); await a.goto(`${s.baseUrl}/admin/auditoria`);
    await a.click('text=Criar backup agora'); await a.waitForSelector('text=Backup criado'); await shot(a, '23-auditoria');
    const files = fs.readdirSync(backups); assert.equal(files.length, 1);
    assert.equal(fs.statSync(path.join(backups, files[0]!)).mode & 0o777, 0o600);
    await a.waitForSelector(`code:has-text("${files[0]}")`);
    assert.ok(await a.locator('td:has-text("Criou backup")').count() >= 1, 'registro de auditoria mostra o backup');
    assert.ok(await a.locator('td:has-text("Criou conta da equipe")').count() >= 1, 'ações com contas também aparecem');
    assert.equal((await a.request.get(`${s.baseUrl}/api/admin/backups/${files[0]}`)).status(), 404, 'sem download');
    const e = await as('editor'); await e.goto(`${s.baseUrl}/admin/auditoria`); await e.waitForSelector('text=Sem permissão');
    assert.equal((await e.request.get(`${s.baseUrl}/api/admin/audit`)).status(), 403);
  });
});
