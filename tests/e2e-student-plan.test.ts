/** E2E (Chromium): app do estudante, etapa 7.5 (plano e nota sobre IA). Pula sem Playwright/Chromium. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { sign } from '../src/server/modules/billing/signing';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const require = createRequire(import.meta.url);
async function loadBrowser(): Promise<any | null> {
  for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright']) { try { return await require(spec).chromium.launch(); } catch { /* próximo */ } }
  return null;
}
const PASS = 'senha-forte-123'; const NOW = new Date('2026-12-20T15:00:00Z');
const MOBILE = { width: 390, height: 844 }; const DESKTOP = { width: 1200, height: 900 };

describe('app do estudante: plano (E2E)', { timeout: 180_000 }, () => {
  const SECRET = 'segredo-de-teste-com-mais-de-16';
  let s: TestServer; let off: TestServer; let browser: any; let out: string; let skip = false;
  const shots = process.env['STUDIUM_SHOTS'];
  before(async () => {
    browser = await loadBrowser(); if (!browser) { skip = true; return; }
    out = tempDir();
    execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' });
    s = await startServer({ webDir: out, billingProvider: 'fake', billingWebhookSecret: SECRET }, () => NOW);
    off = await startServer({ webDir: out }, () => NOW); // pagamentos desligados (padrão)
    for (const [i, c] of [['month', 1990], ['year', 19900]] as const) s.db.prepare("INSERT INTO prices (plan_slug, interval, amount_cents, currency, valid_from) VALUES ('plus', ?, ?, 'BRL', '2026-12-01T00:00:00.000Z')").run(i, c);
  });
  after(async () => { await browser?.close(); await s?.close(); await off?.close(); if (out) fs.rmSync(out, { recursive: true, force: true }); });

  async function page(viewport = MOBILE): Promise<any> {
    const ctx = await browser.newContext({ viewport, locale: 'pt-BR', timezoneId: 'America/Manaus' });
    const p = await ctx.newPage(); p.errors = [] as string[];
    p.on('pageerror', (e: Error) => p.errors.push(e.message));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/fonts\.g|net::ERR|status of 4\d\d|status of 500/.test(m.text())) p.errors.push(m.text()); });
    return p;
  }
  async function shot(p: any, name: string) { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))'); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); } }
  const noHScroll = async (p: any) => assert.ok(await p.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))).then(() => true)') && await p.evaluate('Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll(\'main\')].map(m => Math.round(m.offsetLeft + m.scrollWidth))) <= document.documentElement.clientWidth'), 'rolagem horizontal indevida');
  const text = async (p: any) => (await p.locator('body').innerText()).replace(/\s+/g, ' ');

  async function login(p: any, email: string) {
    await p.goto(`${s.baseUrl}/`); await p.click('button:has-text("Já tenho conta")');
    await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
  }

  async function student(srv: TestServer, email: string) {
    const c = new Client(srv.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Pia Plano', email, password: PASS, timezone: 'America/Manaus' })).status, 201);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
    return c;
  }
  async function hook(ev: object) {
    const raw = JSON.stringify(ev);
    const r = await new Client(s.baseUrl).raw('POST', '/api/billing/webhook/fake', { body: new TextEncoder().encode(raw), headers: { 'Content-Type': 'application/json', 'Studium-Signature': sign(SECRET, raw, NOW.getTime() / 1000) } });
    assert.equal(r.status, 200); return r.json;
  }
  const subRow = (email: string) => s.db.prepare('SELECT status, checkout_ref ref, cancel_at_period_end c FROM subscriptions WHERE user_id = (SELECT id FROM users WHERE email = ?) ORDER BY id DESC').get(email) as any;
  async function openPlan(p: any, srv: TestServer, email: string) {
    await p.goto(`${srv.baseUrl}/`); await p.click('button:has-text("Já tenho conta")'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASS); await p.click('button[type=submit]');
    await p.waitForSelector('h1:has-text("Hoje")'); await p.click('nav a:has-text("Perfil")'); await p.click('a:has-text("Seu plano")'); await p.waitForSelector('[aria-label="Plano atual"]');
  }

  it('pagamentos desligados: mostra o plano gratuito, sem botão de assinar e sem prometer o que não existe', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student(off, 'off@t.com'); const p = await page(); await openPlan(p, off, 'off@t.com'); const b = await text(p);
    assert.match(b, /Gratuito/); assert.match(b, /As assinaturas ainda não estão abertas/); assert.match(b, /Preço ainda não definido/); assert.match(b, /provisórios/);
    assert.equal(await p.locator('main button').count(), 0); assert.equal(await p.locator('.feats li').count(), 3); assert.equal(await p.locator('.feats .pill').count(), 2, 'só simulados já existem');
    await shot(p, '90-plano-fechado');
    // com preço cadastrado e vendas fechadas: mostra o preço, mas continua sem botão
    off.db.prepare("INSERT INTO prices (plan_slug, interval, amount_cents, currency, valid_from) VALUES ('plus', 'month', 1990, 'BRL', '2026-12-01T00:00:00.000Z')").run();
    await p.reload(); await p.waitForSelector('.price'); assert.match(await text(p), /R\$\s?19,90 por mês/); assert.equal(await p.locator('main button').count(), 0); assert.match(await text(p), /ainda não estão abertas/);
    await noHScroll(p); assert.deepEqual(p.errors, []);
  });

  it('ciclo em sandbox: testar → pendente → webhook ativa → cancelar com confirmação → acesso até o fim', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student(s, 'pia@t.com'); const p = await page(); await openPlan(p, s, 'pia@t.com');
    let b = await text(p); assert.match(b, /nenhuma cobrança é feita/); assert.match(b, /R\$\s?19,90 por mês/); assert.match(b, /R\$\s?199,00 por ano/);
    await shot(p, '91-plano-sandbox');
    await p.click('button:has-text("Testar plano anual")'); await p.waitForSelector('[role=status]:has-text("Nada foi cobrado")');
    assert.match(await text(p), /aguardando a confirmação/); assert.match(await text(p), /Plano atual Gratuito/i, 'pedido não libera o plano');
    const row = subRow('pia@t.com'); assert.equal(row.status, 'pending');
    assert.equal((s.db.prepare('SELECT interval FROM prices WHERE id = (SELECT price_id FROM subscriptions WHERE checkout_ref = ?)').get(row.ref) as any).interval, 'year');

    // 02:00Z de 20/12/2027 ainda é dia 19 em Manaus: a data exibida segue o fuso do aluno
    await hook({ id: 'evt_a', type: 'checkout.completed', checkoutRef: row.ref, providerSubRef: 'sub_pia', periodEnd: '2027-12-20T02:00:00.000Z' });
    await p.reload(); await p.waitForSelector('button:has-text("Cancelar assinatura")'); b = await text(p);
    assert.match(b, /STUDIUM Plus/); assert.match(b, /Renova em 19\/12\/2027/); assert.equal(await p.locator('button:has-text("Testar plano")').count(), 0);
    await hook({ id: 'evt_f', type: 'invoice.payment_failed', providerSubRef: 'sub_pia' }); await p.reload(); await p.waitForSelector('button:has-text("Cancelar assinatura")');
    assert.match(await text(p), /O último pagamento falhou\. Seu acesso continua até 19\/12\/2027/);

    await p.click('button:has-text("Cancelar assinatura")'); await p.waitForSelector('[aria-label="Confirmar cancelamento"]'); assert.equal(subRow('pia@t.com').c, 0, 'abrir a confirmação não cancela'); await shot(p, '92-plano-cancelar');
    await p.click('button:has-text("Manter assinatura")'); assert.equal(await p.locator('[aria-label="Confirmar cancelamento"]').count(), 0); assert.equal(subRow('pia@t.com').c, 0);
    await p.click('button:has-text("Cancelar assinatura")'); await p.click('button:has-text("Sim, cancelar")'); await p.waitForSelector('[role=status]:has-text("Assinatura cancelada")');
    assert.equal(subRow('pia@t.com').c, 1); assert.match(await text(p), /Seu acesso vai até 19\/12\/2027/); assert.equal(await p.locator('button:has-text("Cancelar assinatura")').count(), 0);
    await noHScroll(p); assert.deepEqual(p.errors, []);
  });

  it('falha no checkout ou no cancelamento aparece e não muda o estado', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student(s, 'erro@t.com'); const p = await page(); await openPlan(p, s, 'erro@t.com');
    await p.route('**/api/billing/checkout', (r: any) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: { code: 'payment_provider_error', message: 'Não foi possível iniciar o pagamento agora.' } }) }));
    await p.click('button:has-text("Testar plano mensal")'); await p.waitForSelector('.banner-error:has-text("Não foi possível iniciar o pagamento agora")');
    assert.equal(subRow('erro@t.com'), undefined); assert.equal(await p.locator('button:has-text("Testar plano mensal")').isDisabled(), false, 'dá para tentar de novo');
  });

  it('nota sobre IA: acessível pelo Perfil', async (t) => {
    if (skip) return t.skip('Playwright/Chromium indisponível');
    await student(off, 'ia@t.com'); const p = await page(); await openPlan(p, off, 'ia@t.com'); await p.click('a[aria-label="Voltar ao perfil"]');
    await p.click('a:has-text("Como usamos IA")'); await p.waitForSelector('h1:has-text("Como usamos IA")'); assert.match(await text(p), /outra pessoa da equipe lê e aprova/);
    await noHScroll(p); await shot(p, '93-sobre-ia'); assert.deepEqual(p.errors, []);
  });
});
