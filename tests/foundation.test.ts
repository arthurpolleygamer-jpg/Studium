import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { Client, startServer, tempDir, type TestServer } from './helpers';

describe('migrações', () => {
  it('aplica tudo uma vez e é idempotente', () => {
    const db = openDb(':memory:');
    const first = migrate(db);
    assert.ok(first.applied.length >= 1);
    assert.deepEqual(migrate(db).applied, []);
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
    ).map((t) => t.name);
    assert.ok(tables.includes('users'));
    assert.ok(tables.includes('sessions'));
    db.close();
  });

  it('liga as chaves estrangeiras', () => {
    const db = openDb(':memory:');
    migrate(db);
    assert.throws(() =>
      db
        .prepare("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (999, 'x', 'y')")
        .run(),
    );
    db.close();
  });

  it('faz rollback se uma migração falha, sem registrá-la', () => {
    const db = openDb(':memory:');
    assert.throws(() =>
      migrate(db, [
        { id: '0001_ok', sql: 'CREATE TABLE a (id INTEGER)' },
        { id: '0002_quebrada', sql: 'CREATE TABLE b (id INTEGER); CREATE TABLE b (id INTEGER);' },
      ]),
    );
    const ids = (db.prepare('SELECT id FROM schema_migrations').all() as { id: string }[]).map((r) => r.id);
    assert.deepEqual(ids, ['0001_ok']);
    const hasB = db.prepare("SELECT 1 FROM sqlite_master WHERE name='b'").get();
    assert.equal(hasB, undefined);
    db.close();
  });

  it('rejeita IDs duplicados ou fora de ordem', () => {
    const db = openDb(':memory:');
    assert.throws(() => migrate(db, [{ id: '1', sql: '' }, { id: '1', sql: '' }]), /duplicados/);
    assert.throws(() => migrate(db, [{ id: '2', sql: '' }, { id: '1', sql: '' }]), /fora de ordem/);
    db.close();
  });

  it('persiste dados em arquivo entre aberturas', () => {
    const file = path.join(tempDir(), 'persist.db');
    let db = openDb(file);
    migrate(db);
    db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('a@b.co', 'A', 'h')").run();
    db.close();
    db = openDb(file);
    migrate(db);
    const row = db.prepare('SELECT name FROM users WHERE email = ?').get('a@b.co') as { name: string };
    assert.equal(row.name, 'A');
    db.close();
  });
});

describe('servidor HTTP', () => {
  let srv: TestServer;
  let client: Client;
  beforeEach(async () => {
    srv = await startServer();
    client = new Client(srv.baseUrl);
  });
  afterEach(() => srv.close());

  it('responde ao health check e envia cabeçalhos de segurança', async () => {
    const res = await client.get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  });

  it('devolve 404 em JSON para rota de API inexistente', async () => {
    const res = await client.get('/api/nao-existe');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'not_found');
  });

  it('devolve 405 quando o método não é permitido', async () => {
    const res = await client.post('/api/health', {});
    assert.equal(res.status, 405);
  });

});

describe('arquivos estáticos', () => {
  let srv: TestServer;
  let web: string;
  beforeEach(async () => {
    web = tempDir();
    fs.writeFileSync(path.join(web, 'index.html'), '<h1>app</h1>');
    fs.writeFileSync(path.join(web, 'app.js'), 'console.log(1)');
    fs.writeFileSync(path.join(path.dirname(web), 'segredo.txt'), 'nao vazar');
    srv = await startServer({ webDir: web });
  });
  afterEach(() => srv.close());

  it('serve index e assets, com fallback de SPA para rotas sem extensão', async () => {
    const index = await fetch(srv.baseUrl + '/');
    assert.equal(index.status, 200);
    assert.match(await index.text(), /app/);
    const js = await fetch(srv.baseUrl + '/app.js');
    assert.match(js.headers.get('content-type') ?? '', /javascript/);
    const spa = await fetch(srv.baseUrl + '/trilha/matematica');
    assert.match(await spa.text(), /app/);
  });

  it('devolve 404 para arquivo estático inexistente', async () => {
    const res = await fetch(srv.baseUrl + '/sumiu.js');
    assert.equal(res.status, 404);
  });

  it('bloqueia path traversal', async () => {
    const res = await fetch(srv.baseUrl + '/..%2Fsegredo.txt');
    const text = await res.text();
    assert.ok(!text.includes('nao vazar'));
  });
});
