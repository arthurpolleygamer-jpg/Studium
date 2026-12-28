import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer } from './helpers';

const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });

describe('GET /api/admin/content (conteúdo vivo)', () => {
  let s: TestServer; const C: Record<string, Client> = {}; const ID: Record<string, number> = {};
  beforeEach(async () => {
    s = await startServer();
    for (const r of ['editor', 'admin', 'teacher', 'student'] as Role[]) {
      C[r] = new Client(s.baseUrl);
      assert.equal((await C[r]!.post('/api/auth/register', { name: r, email: `${r}@t.com`, password: 'senha-forte-1' })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`); ID[r] = one(s, 'SELECT id FROM users WHERE email=?', `${r}@t.com`).id;
    }
  });
  afterEach(() => s.close());
  const list = async (c: Client, q = '') => (await c.get(`/api/admin/content${q}`));

  it('permissões e validação de filtros', async () => {
    assert.equal((await list(new Client(s.baseUrl))).status, 401);
    assert.equal((await list(C.student!)).status, 403);
    assert.equal((await list(C.editor!)).status, 200);
    for (const bad of ['?entityType=x', '?status=draft', '?lessonId=0', '?limit=0', '?limit=201', '?offset=-1']) assert.equal((await list(C.editor!, bad)).status, 400, bad);
  });
  it('lista questões e aulas com contexto; filtra por status, lição e busca (com curingas escapados)', async () => {
    const qs = (await list(C.editor!, '?limit=200')).body.items;
    assert.equal(qs.length, one(s, 'SELECT COUNT(*) n FROM questions').n);
    const first = qs[0]; const row = one(s, 'SELECT q.prompt, q.version, l.title lt FROM questions q JOIN lessons l ON l.id=q.lesson_id WHERE q.id=?', first.id);
    assert.deepEqual([first.title, first.version, first.status, first.openRevisionId, first.entityType], [row.prompt, row.version, 'published', null, 'question']);
    const ls = (await list(C.editor!, '?entityType=lesson&limit=200')).body.items;
    assert.equal(ls.length, one(s, 'SELECT COUNT(*) n FROM lessons').n); assert.equal(ls[0].lessonId, null);
    s.db.prepare("UPDATE questions SET status='archived' WHERE id=?").run(first.id);
    assert.deepEqual((await list(C.editor!, '?status=archived')).body.items.map((x: any) => x.id), [first.id]);
    assert.ok(!(await list(C.editor!, '?status=published&limit=200')).body.items.some((x: any) => x.id === first.id));
    const lid = one(s, 'SELECT lesson_id l FROM questions WHERE id = (SELECT MAX(id) FROM questions)').l;
    assert.ok((await list(C.editor!, `?lessonId=${lid}`)).body.items.every((x: any) => x.lessonId === lid));
    assert.equal((await list(C.editor!, `?entityType=lesson&lessonId=${lid}`)).body.items.length, 1);
    s.db.prepare('UPDATE questions SET prompt = ? WHERE id = ?').run('Quanto é 100% de 50?', qs[1].id);
    assert.deepEqual((await list(C.editor!, `?q=${encodeURIComponent('100%')}`)).body.items.map((x: any) => x.id), [qs[1].id]);
    assert.equal((await list(C.editor!, `?q=${encodeURIComponent('%')}&limit=200`)).body.items.length, one(s, "SELECT COUNT(*) n FROM questions WHERE instr(prompt, '%') > 0").n, '% é literal, não curinga');
    assert.equal((await list(C.editor!, `?q=${encodeURIComponent('_')}&limit=200`)).body.items.length, one(s, "SELECT COUNT(*) n FROM questions WHERE instr(prompt, '_') > 0").n, '_ é literal');
    assert.equal((await list(C.editor!, `?q=${encodeURIComponent("' OR 1=1 --")}`)).body.items.length, 0);
    assert.equal((await list(C.editor!, '?limit=2&offset=1')).body.items[0].id, qs[1].id);
  });
  it('marca conteúdo com revisão em aberto', async () => {
    const q = (await list(C.editor!)).body.items[0];
    const r = await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: q.id, data: {} });
    assert.equal(r.status, 201);
    assert.equal((await list(C.editor!)).body.items[0].openRevisionId, r.body.revision.id);
    assert.equal((await C.editor!.post(`/api/admin/revisions/${r.body.revision.id}/submit`)).status, 200);
    assert.equal((await list(C.editor!)).body.items[0].openRevisionId, r.body.revision.id, 'em revisão continua marcado');
    s.db.prepare("UPDATE cms_revisions SET status='approved', reviewer_id=? WHERE id=?").run(ID.admin!, r.body.revision.id);
    assert.equal((await list(C.editor!)).body.items[0].openRevisionId, r.body.revision.id, 'aprovado continua marcado');
    s.db.prepare("UPDATE cms_revisions SET status='draft' WHERE id=?").run(r.body.revision.id);
    await C.editor!.post(`/api/admin/revisions/${r.body.revision.id}/discard`);
    assert.equal((await list(C.editor!)).body.items[0].openRevisionId, null);
  });
  it('professor só vê as disciplinas atribuídas (sem atribuição: nada)', async () => {
    assert.deepEqual((await list(C.teacher!)).body.items, []);
    const subj = one(s, 'SELECT t.subject_id s FROM lessons l JOIN topics t ON t.id=l.topic_id ORDER BY l.id LIMIT 1').s;
    s.db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)').run(ID.teacher!, subj);
    const items = (await list(C.teacher!, '?limit=200')).body.items;
    assert.ok(items.length > 0 && items.length < one(s, 'SELECT COUNT(*) n FROM questions').n);
    const name = one(s, 'SELECT name FROM subjects WHERE id=?', subj).name;
    assert.ok(items.every((x: any) => x.subject === name));
    assert.deepEqual((await list(C.teacher!, '?entityType=lesson&limit=200')).body.items.every((x: any) => x.subject === name), true);
  });
});
