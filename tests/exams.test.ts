import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer } from './helpers';

const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const all = (s: TestServer, sql: string, ...a: any[]) => (s.db.prepare(sql).all(...a) as any[]).map((r) => ({ ...r }));

describe('simulados no CMS (12.7)', () => {
  let s: TestServer; const C: Record<string, Client> = {}; const ID: Record<string, number> = {};
  let qs: number[];
  beforeEach(async () => {
    s = await startServer();
    for (const r of ['editor', 'reviewer', 'admin', 'teacher', 'student'] as Role[]) {
      C[r] = new Client(s.baseUrl);
      assert.equal((await C[r]!.post('/api/auth/register', { name: r, email: `${r}@t.com`, password: 'senha-forte-1' })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`); ID[r] = one(s, 'SELECT id FROM users WHERE email=?', `${r}@t.com`).id;
    }
    qs = all(s, "SELECT id FROM questions WHERE status='published' ORDER BY id LIMIT 6").map((r) => r.id);
  });
  afterEach(() => s.close());
  const data = (over: object = {}) => ({ title: 'Simulado 1', description: 'Teste', durationMinutes: 60, questionIds: [qs[2]!, qs[0]!, qs[1]!], ...over });
  const draft = (d: object, entityId: number | null = null, c = C.editor!) => c.post('/api/admin/revisions', { entityType: 'exam', entityId, data: d });
  async function publish(d: object, entityId: number | null = null) {
    const r = await draft(d, entityId); assert.equal(r.status, 201, JSON.stringify(r.body));
    const rid = r.body.revision.id;
    assert.equal((await C.editor!.post(`/api/admin/revisions/${rid}/submit`)).status, 200);
    assert.equal((await C.reviewer!.post(`/api/admin/revisions/${rid}/approve`)).status, 200);
    const p = await C.admin!.post(`/api/admin/revisions/${rid}/publish`); assert.equal(p.status, 200, JSON.stringify(p.body));
    return p.body.revision;
  }

  it('fluxo completo: publica projetando exams + exam_questions na ordem escolhida', async () => {
    const rev = await publish(data());
    assert.equal(rev.entityType, 'exam');
    const ex = one(s, 'SELECT * FROM exams WHERE id = ?', rev.entityId);
    assert.deepEqual([ex.title, ex.description, ex.duration_minutes, ex.status, ex.version], ['Simulado 1', 'Teste', 60, 'published', 1]);
    assert.deepEqual(all(s, 'SELECT position, question_id FROM exam_questions WHERE exam_id=? ORDER BY position', ex.id).map((r) => [r.position, r.question_id]), [[0, qs[2]], [1, qs[0]], [2, qs[1]]]);
  });
  it('editar um simulado publicado gera v2 e reescreve as questões', async () => {
    const rev = await publish(data());
    await publish(data({ title: 'Simulado 1b', durationMinutes: 90, questionIds: [qs[3]!, qs[4]!] }), rev.entityId);
    const ex = one(s, 'SELECT * FROM exams WHERE id = ?', rev.entityId);
    assert.deepEqual([ex.title, ex.duration_minutes, ex.version], ['Simulado 1b', 90, 2]);
    assert.deepEqual(all(s, 'SELECT question_id q FROM exam_questions WHERE exam_id=? ORDER BY position', ex.id).map((r) => r.q), [qs[3], qs[4]]);
    assert.equal(one(s, 'SELECT COUNT(*) n FROM exams').n, 1);
  });
  it('validação: limites, duplicatas, questões inexistentes/arquivadas/sem direitos', async () => {
    const bad = async (d: object, field?: string) => {
      const r = await draft(d); assert.equal(r.status, 201); // rascunho é permitido incompleto
      const sub = await C.editor!.post(`/api/admin/revisions/${r.body.revision.id}/submit`);
      assert.equal(sub.status, 422, JSON.stringify(sub.body));
      if (field) assert.ok(JSON.stringify(sub.body).includes(field), JSON.stringify(sub.body));
    };
    await bad(data({ title: '' }), 'title');
    await bad(data({ durationMinutes: 4 }), 'durationMinutes');
    await bad(data({ durationMinutes: 361 }), 'durationMinutes');
    await bad(data({ questionIds: [] }), 'questionIds');
    await bad(data({ questionIds: [qs[0], qs[0]] }));
    await bad(data({ questionIds: [999999] }), 'questionIds.0');
    s.db.prepare("UPDATE questions SET status='archived' WHERE id=?").run(qs[1]!);
    await bad(data({ questionIds: [qs[0], qs[1]] }), 'questionIds.1');
    s.db.prepare("UPDATE questions SET status='published' WHERE id=?").run(qs[1]!);
    const bank = one(s, "SELECT id FROM question_banks LIMIT 1").id;
    s.db.prepare("UPDATE questions SET origin='official', bank_id=?, year=2020 WHERE id=?").run(bank, qs[4]!);
    s.db.prepare("UPDATE question_banks SET rights_status='unverified' WHERE id=?").run(bank);
    await bad(data({ questionIds: [qs[4]] }), 'questionIds.0');
  });
  it('arquivar/restaurar; restaurar bloqueado se alguma questão foi despublicada', async () => {
    const rev = await publish(data()); const id = rev.entityId;
    assert.equal((await C.admin!.post(`/api/admin/exams/${id}/archive`)).status, 204);
    assert.equal(one(s, 'SELECT status FROM exams WHERE id=?', id).status, 'archived');
    s.db.prepare("UPDATE questions SET status='archived' WHERE id=?").run(qs[0]!);
    const r = await C.admin!.post(`/api/admin/exams/${id}/restore`);
    assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'exam_has_unpublished_questions');
    assert.equal(one(s, 'SELECT status FROM exams WHERE id=?', id).status, 'archived');
    s.db.prepare("UPDATE questions SET status='published' WHERE id=?").run(qs[0]!);
    assert.equal((await C.admin!.post(`/api/admin/exams/${id}/restore`)).status, 204);
    assert.equal((await C.editor!.post(`/api/admin/exams/${id}/archive`)).status, 403);
  });
  it('ninguém aprova o próprio simulado; aluno não acessa', async () => {
    const r = await draft(data(), null, C.admin!); const rid = r.body.revision.id;
    assert.equal((await C.admin!.post(`/api/admin/revisions/${rid}/submit`)).status, 200);
    assert.notEqual((await C.admin!.post(`/api/admin/revisions/${rid}/approve`)).status, 200);
    assert.equal((await draft(data(), null, C.student!)).status, 403);
  });
  it('professor (escopo por disciplina) não vê nem cria simulados', async () => {
    const rev = await publish(data());
    const subj = one(s, 'SELECT t.subject_id s FROM lessons l JOIN topics t ON t.id=l.topic_id ORDER BY l.id LIMIT 1').s;
    s.db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)').run(ID.teacher!, subj);
    assert.notEqual((await draft(data(), null, C.teacher!)).status, 201);
    assert.deepEqual((await C.teacher!.get('/api/admin/content?entityType=exam')).body.items, []);
    assert.notEqual((await C.teacher!.get(`/api/admin/revisions?entityType=exam`)).body?.revisions?.length ?? 0, 1);
    void rev;
  });
  it('listagem de simulados e filtro ids; problemCount', async () => {
    const rev = await publish(data());
    const items = (await C.editor!.get('/api/admin/content?entityType=exam')).body.items;
    assert.equal(items.length, 1);
    assert.deepEqual([items[0].id, items[0].title, items[0].topic, items[0].subject, items[0].problemCount], [rev.entityId, 'Simulado 1', '3 questões · 60 min', 'Simulado', 0]);
    s.db.prepare("UPDATE questions SET status='archived' WHERE id=?").run(qs[0]!);
    assert.equal((await C.editor!.get('/api/admin/content?entityType=exam')).body.items[0].problemCount, 1);
    const byIds = (await C.editor!.get(`/api/admin/content?entityType=question&ids=${qs[1]},${qs[2]}`)).body.items.map((x: any) => x.id).sort();
    assert.deepEqual(byIds, [qs[1], qs[2]].sort());
    for (const b of ['ids=', 'ids=0', 'ids=a', 'ids=1.5']) assert.equal((await C.editor!.get(`/api/admin/content?${b}`)).status, 400, b);
    const many = Array.from({ length: 201 }, (_, i) => i + 1).join(',');
    assert.equal((await C.editor!.get(`/api/admin/content?ids=${many}`)).status, 400);
  });
  it('dashboard conta simulados publicados', async () => {
    await publish(data());
    const d = await C.admin!.get('/api/admin/dashboard');
    assert.equal(d.status, 200);
    assert.equal(JSON.stringify(d.body).includes('"exams":1'), true, JSON.stringify(d.body).slice(0, 300));
  });
  it('migração 0012 preserva revisões antigas e mantém os índices únicos', () => {
    assert.ok(one(s, "SELECT COUNT(*) n FROM cms_revisions").n > 0);
    assert.equal(all(s, "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='cms_revisions' AND name LIKE 'idx_cms_%'").length, 5);
    assert.throws(() => s.db.prepare("INSERT INTO cms_revisions (entity_type, entity_id, status, author_id, data) VALUES ('x', 1, 'draft', ?, '{}')").run(ID.admin!));
  });
});
