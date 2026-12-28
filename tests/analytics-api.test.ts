import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer, insertAnswer } from './helpers';

const NOW = new Date('2026-12-20T15:00:00Z');
describe('GET /api/admin/analytics', () => {
  let s: TestServer; const C: Record<string, Client> = {};
  beforeEach(async () => {
    s = await startServer({}, () => NOW);
    for (const r of ['teacher', 'reviewer', 'editor', 'admin', 'superadmin', 'student'] as Role[]) {
      C[r] = new Client(s.baseUrl);
      assert.equal((await C[r]!.post('/api/auth/register', { name: r, email: `${r}@t.com`, password: 'senha-forte-1' })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
  });
  afterEach(() => s.close());

  it('só admin e superadmin; anônimo 401, demais 403', async () => {
    assert.equal((await new Client(s.baseUrl).get('/api/admin/analytics')).status, 401);
    for (const r of ['student', 'teacher', 'reviewer', 'editor']) assert.equal((await C[r]!.get('/api/admin/analytics')).status, 403, r);
    for (const r of ['admin', 'superadmin']) assert.equal((await C[r]!.get('/api/admin/analytics')).status, 200, r);
  });
  it('só agregados: nenhum identificador, e-mail ou nome de aluno na resposta; sem cache', async () => {
    const q = s.db.prepare('SELECT q.id, l.topic_id t FROM questions q JOIN lessons l ON l.id=q.lesson_id LIMIT 1').get() as any;
    const uid = Number(s.db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES ('segredo@aluno.com', 'Maria Segredo', 'x', 'student')").run().lastInsertRowid);
    insertAnswer(s.db, { userId: uid, questionId: q.id, correct: true, day: '2026-12-20' });
    const r = await C.admin!.get('/api/admin/analytics');
    assert.equal(r.status, 200);
    const text = JSON.stringify(r.body);
    for (const leak of ['segredo@aluno.com', 'Maria Segredo', 'userId', 'user_id', 'email']) assert.ok(!text.includes(leak), leak);
    assert.equal(r.body.dau.value, 1);
    assert.equal(r.body.retention.d1.status, 'no_data', 'um aluno só: nada de taxa');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
});
