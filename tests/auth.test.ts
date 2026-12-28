import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { parseCookies, serializeCookie } from '../src/server/http/cookies';
import { RateLimiter } from '../src/server/http/rate-limit';
import { hashPassword, verifyPassword } from '../src/server/modules/auth/password';
import { createSession, deleteSession, purgeExpiredSessions, resolveSession } from '../src/server/modules/auth/sessions';
import { Client, startServer, type TestServer } from './helpers';

describe('senhas', () => {
  it('gera hashes distintos (salt) e verifica corretamente', async () => {
    const a = await hashPassword('senha-segura-123');
    const b = await hashPassword('senha-segura-123');
    assert.notEqual(a, b);
    assert.match(a, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal(await verifyPassword('senha-segura-123', a), true);
    assert.equal(await verifyPassword('senha-segura-124', a), false);
  });

  it('rejeita hash malformado sem lançar erro', async () => {
    assert.equal(await verifyPassword('x', 'lixo'), false);
    assert.equal(await verifyPassword('x', 'md5$1$2$3$4$5'), false);
  });

  it('trata a mesma senha em formas Unicode equivalentes como iguais', async () => {
    const h = await hashPassword('café-forte-1');
    assert.equal(await verifyPassword('café-forte-1', h), true);
  });
});

describe('cookies', () => {
  it('lê múltiplos cookies e valores codificados', () => {
    assert.deepEqual(parseCookies('a=1; b=x%20y; c'), { a: '1', b: 'x y' });
    assert.deepEqual(parseCookies(undefined), {});
  });

  it('serializa com HttpOnly e SameSite=Lax; Secure só se pedido', () => {
    const c = serializeCookie('s', 'v', { maxAgeSeconds: 60 });
    assert.match(c, /HttpOnly/);
    assert.match(c, /SameSite=Lax/);
    assert.match(c, /Max-Age=60/);
    assert.doesNotMatch(c, /Secure/);
    assert.match(serializeCookie('s', 'v', { secure: true }), /Secure/);
  });
});

describe('limitador de tentativas', () => {
  it('bloqueia após o máximo e libera quando a janela passa', () => {
    let t = 0;
    const rl = new RateLimiter(3, 1000, () => t);
    assert.equal(rl.hit('k'), true);
    assert.equal(rl.hit('k'), true);
    assert.equal(rl.hit('k'), true);
    assert.equal(rl.hit('k'), false);
    assert.equal(rl.hit('outra'), true);
    t = 1001;
    assert.equal(rl.hit('k'), true);
  });

  it('reset zera a contagem', () => {
    const rl = new RateLimiter(1, 1000, () => 0);
    rl.hit('k');
    assert.equal(rl.hit('k'), false);
    rl.reset('k');
    assert.equal(rl.hit('k'), true);
  });
});

describe('sessões (banco)', () => {
  function setup() {
    const db = openDb(':memory:');
    migrate(db);
    db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('a@b.co', 'Ana', 'h')").run();
    return db;
  }

  it('cria, resolve e apaga; só o hash do token é gravado', () => {
    const db = setup();
    const { token } = createSession(db, 1, 30);
    const stored = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    assert.notEqual(stored.token_hash, token);
    assert.equal(stored.token_hash.length, 64);
    assert.equal(resolveSession(db, token)?.email, 'a@b.co');
    deleteSession(db, token);
    assert.equal(resolveSession(db, token), null);
    db.close();
  });

  it('expira sessões vencidas e as remove', () => {
    const db = setup();
    const now = new Date('2026-01-01T00:00:00Z');
    const { token } = createSession(db, 1, 1, now);
    assert.ok(resolveSession(db, token, new Date('2026-01-01T23:59:00Z')));
    assert.equal(resolveSession(db, token, new Date('2026-01-02T00:00:01Z')), null);
    assert.equal((db.prepare('SELECT COUNT(*) c FROM sessions').get() as { c: number }).c, 0);

    createSession(db, 1, 1, now);
    assert.equal(purgeExpiredSessions(db, new Date('2026-02-01T00:00:00Z')), 1);
    db.close();
  });

  it('token inexistente não resolve', () => {
    const db = setup();
    assert.equal(resolveSession(db, 'inventado'), null);
    db.close();
  });
});

describe('API de autenticação', () => {
  let srv: TestServer;
  let c: Client;
  const ana = { name: 'Ana Souza', email: 'ana@exemplo.com', password: 'senha-forte-1' };

  beforeEach(async () => {
    srv = await startServer();
    c = new Client(srv.baseUrl);
  });
  afterEach(() => srv.close());

  it('cadastra, já autentica e expõe o usuário em /me', async () => {
    const reg = await c.post('/api/auth/register', ana);
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.email, 'ana@exemplo.com');
    assert.equal(reg.body.user.password_hash, undefined);
    assert.equal(reg.body.user.timezone, 'America/Sao_Paulo');

    const me = await c.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.name, 'Ana Souza');
  });

  it('cookie de sessão é HttpOnly e SameSite=Lax', async () => {
    const reg = await c.post('/api/auth/register', ana);
    const cookie = reg.headers.getSetCookie()[0] ?? '';
    assert.match(cookie, /^studium_session=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(cookie, /Secure/);
  });

  it('marca o cookie como Secure quando configurado', async () => {
    await srv.close();
    srv = await startServer({ secureCookies: true });
    c = new Client(srv.baseUrl);
    const reg = await c.post('/api/auth/register', ana);
    assert.match(reg.headers.getSetCookie()[0] ?? '', /Secure/);
  });

  it('nunca guarda a senha nem o token em texto puro', async () => {
    const reg = await c.post('/api/auth/register', ana);
    const token = (reg.headers.getSetCookie()[0] ?? '').split(';')[0]!.split('=')[1]!;
    const u = srv.db.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
    assert.ok(u.password_hash.startsWith('scrypt$'));
    assert.ok(!u.password_hash.includes(ana.password));
    const s = srv.db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    assert.notEqual(s.token_hash, token);
  });

  it('recusa e-mail repetido, sem diferenciar maiúsculas', async () => {
    await c.post('/api/auth/register', ana);
    const dup = await new Client(srv.baseUrl).post('/api/auth/register', {
      ...ana,
      email: 'ANA@Exemplo.com',
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'email_taken');
  });

  it('valida os dados do cadastro com mensagens por campo', async () => {
    const res = await c.post('/api/auth/register', { name: '', email: 'nao-e-email', password: '123' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'validation_error');
    const fields = res.body.error.details.map((d: { field: string }) => d.field).sort();
    assert.deepEqual(fields, ['email', 'name', 'password']);
  });

  it('valida o fuso horário', async () => {
    const bad = await c.post('/api/auth/register', { ...ana, timezone: 'Marte/Olympus' });
    assert.equal(bad.status, 400);
    const ok = await c.post('/api/auth/register', { ...ana, timezone: 'America/Boa_Vista' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.user.timezone, 'America/Boa_Vista');
  });

  it('faz login com a senha certa em um cliente novo', async () => {
    await c.post('/api/auth/register', ana);
    const other = new Client(srv.baseUrl);
    assert.equal((await other.get('/api/auth/me')).status, 401);
    const login = await other.post('/api/auth/login', { email: 'ANA@exemplo.com', password: ana.password });
    assert.equal(login.status, 200);
    assert.equal((await other.get('/api/auth/me')).status, 200);
  });

  it('dá a mesma resposta para senha errada e e-mail inexistente', async () => {
    await c.post('/api/auth/register', ana);
    const wrongPass = await new Client(srv.baseUrl).post('/api/auth/login', { email: ana.email, password: 'errada-123' });
    const noUser = await new Client(srv.baseUrl).post('/api/auth/login', { email: 'ninguem@exemplo.com', password: 'errada-123' });
    assert.equal(wrongPass.status, 401);
    assert.equal(noUser.status, 401);
    assert.deepEqual(wrongPass.body, noUser.body);
  });

  it('bloqueia com 429 após muitas tentativas e o bloqueio é por e-mail', async () => {
    await c.post('/api/auth/register', ana);
    const attacker = new Client(srv.baseUrl);
    for (let i = 0; i < 10; i++) {
      const r = await attacker.post('/api/auth/login', { email: ana.email, password: `chute-${i}-xx` });
      assert.equal(r.status, 401);
    }
    const blocked = await attacker.post('/api/auth/login', { email: ana.email, password: ana.password });
    assert.equal(blocked.status, 429);
    // outro e-mail, mesmo IP, não é afetado
    const other = await attacker.post('/api/auth/login', { email: 'outra@exemplo.com', password: 'qualquer-1' });
    assert.equal(other.status, 401);
  });

  it('logout invalida a sessão no servidor, inclusive para quem guardou o cookie', async () => {
    const reg = await c.post('/api/auth/register', ana);
    const raw = (reg.headers.getSetCookie()[0] ?? '').split(';')[0]!;
    const out = await c.post('/api/auth/logout');
    assert.equal(out.status, 204);
    assert.match(out.headers.getSetCookie()[0] ?? '', /Max-Age=0/);
    assert.equal((await c.get('/api/auth/me')).status, 401);
    const replay = await fetch(srv.baseUrl + '/api/auth/me', { headers: { Cookie: raw } });
    assert.equal(replay.status, 401);
  });

  it('logout sem sessão não falha', async () => {
    assert.equal((await c.post('/api/auth/logout')).status, 204);
  });

  it('rota protegida recusa cookie forjado', async () => {
    const res = await fetch(srv.baseUrl + '/api/auth/me', { headers: { Cookie: 'studium_session=forjado' } });
    assert.equal(res.status, 401);
  });

  it('exige JSON nas mutações (415) e rejeita JSON malformado (400)', async () => {
    const form = await fetch(srv.baseUrl + '/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'name=x&email=x%40y.co&password=12345678',
    });
    assert.equal(form.status, 415);
    const broken = await fetch(srv.baseUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{quebrado',
    });
    assert.equal(broken.status, 400);
    assert.equal(srv.db.prepare('SELECT COUNT(*) c FROM users').get()!.c, 0);
  });

  it('limita o tamanho do corpo', async () => {
    const res = await fetch(srv.baseUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200_000) }),
    });
    assert.equal(res.status, 413);
  });
});
