import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer } from './helpers';

const PASS = 'senha-forte-123'; let s: TestServer; let now = new Date('2026-12-20T15:00:00Z');
const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any;
async function person(email: string, role: Role = 'student') {
  const c = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: `Nome ${email}`, email, password: PASS, timezone: 'America/Manaus' })).status, 201);
  const id = one('SELECT id FROM users WHERE email = ?', email).id as number; if (role === 'student') await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); else s.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id); return { c, id };
}
const right = (q: number) => one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q).p as number;
async function lesson(c: Client, wrong: number, finish = true) {
  const nx = (await c.get('/api/trail')).body.next; const att = (await c.post(`/api/lessons/${nx.lessonId}/attempts`)).body;
  for (const [i, q] of att.questions.entries()) await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: i < wrong ? (right(q.id) + 1) % 4 : right(q.id) });
  if (finish) assert.equal((await c.post(`/api/attempts/${att.attemptId}/finish`)).status, 200); return att;
}
before(async () => { s = await startServer({}, () => now); }); after(async () => { await s.close(); });

describe('ver o que errei', () => {
  it('só depois de concluir; só os erros, com resposta dada, certa e explicação; só da própria pessoa', async () => {
    const a = await person('erra@t.com'); const att = await lesson(a.c, 2, false); const url = `/api/attempts/${att.attemptId}/mistakes`;
    assert.equal((await a.c.get(url)).body.error.code, 'attempt_open'); await a.c.post(`/api/attempts/${att.attemptId}/finish`);
    const items = (await a.c.get(url)).body.items; assert.deepEqual(items.map((x: any) => x.questionId), att.questions.slice(0, 2).map((q: any) => q.id));
    for (const m of items) { const lab = (p: number) => one('SELECT label l FROM question_options WHERE question_id = ? AND position = ?', m.questionId, p).l; assert.equal(m.correct, lab(right(m.questionId))); assert.equal(m.selected, lab((right(m.questionId) + 1) % 4)); assert.equal(m.explanation, one('SELECT explanation e FROM questions WHERE id = ?', m.questionId).e); }
    const b = await person('outra@t.com'); assert.equal((await b.c.get(url)).status, 404); assert.equal((await new Client(s.baseUrl).get(url)).status, 401);
  });
});

describe('reportar problema', () => {
  it('só questão que a pessoa respondeu; valida motivo e texto; repetir atualiza em vez de duplicar', async () => {
    const a = await person('avisa@t.com'); const att = await lesson(a.c, 1); const q = att.questions[0].id; const url = `/api/questions/${q}/reports`;
    const never = one('SELECT id FROM questions WHERE id NOT IN (SELECT question_id FROM answers) LIMIT 1').id; assert.equal((await a.c.post(`/api/questions/${never}/reports`, { reason: 'typo' })).status, 404); assert.equal((await a.c.post('/api/questions/999999/reports', { reason: 'typo' })).status, 404);
    for (const bad of [{}, { reason: 'x' }, { reason: 'other' }, { reason: 'other', note: '   ' }, { reason: 'typo', note: 'a'.repeat(501) }, { reason: 'typo', userId: 1 }]) assert.equal((await a.c.post(url, bad)).status, 400, JSON.stringify(bad));
    assert.equal((await new Client(s.baseUrl).post(url, { reason: 'typo' })).status, 401);
    assert.equal((await a.c.post(url, { reason: 'typo' })).status, 204); assert.equal((await a.c.post(url, { reason: 'other', note: 'falta o gráfico' })).status, 204);
    assert.deepEqual({ ...one('SELECT COUNT(*) n, MAX(reason) r, MAX(note) t FROM question_reports WHERE question_id = ? AND user_id = ?', q, a.id) }, { n: 1, r: 'other', t: 'falta o gráfico' });
  });
  it('equipe: agrupa por questão, sem identificar quem avisou; professor só vê e encerra a própria disciplina; estudante e revisor não encerram', async () => {
    const x = await person('x@t.com'); const y = await person('y@t.com'); const at = await lesson(x.c, 1); await lesson(y.c, 1); const q = at.questions[1].id;
    await x.c.post(`/api/questions/${q}/reports`, { reason: 'unclear', note: 'enunciado ambíguo' }); await y.c.post(`/api/questions/${q}/reports`, { reason: 'wrong_answer' });
    const ed = await person('ed@t.com', 'editor'); const rev = await person('rev@t.com', 'reviewer'); const prof = await person('prof@t.com', 'teacher'); const L = '/api/admin/question-reports';
    assert.equal((await x.c.get(L)).status, 403); const r = await ed.c.get(L); const g = r.body.items.find((i: any) => i.questionId === q); assert.equal(g.reports.length, 2); assert.equal(r.body.items[0].questionId, q, 'mais reportada primeiro');
    assert.doesNotMatch(JSON.stringify(r.body), /x@t\.com|y@t\.com|Nome |user/i);
    assert.deepEqual((await prof.c.get(L)).body.items, []); assert.equal((await prof.c.post(`${L}/${q}/resolve`, { upTo: g.upTo })).status, 403); assert.equal((await rev.c.post(`${L}/${q}/resolve`, { upTo: g.upTo })).status, 403); assert.equal((await x.c.post(`${L}/${q}/resolve`, { upTo: g.upTo })).status, 403);
    // um aviso novo chega enquanto o editor lê a lista: não pode ser encerrado sem ser visto
    const z = await person('z@t.com'); await lesson(z.c, 0); await z.c.post(`/api/questions/${q}/reports`, { reason: 'typo', note: 'chegou depois' });
    assert.equal((await ed.c.post(`${L}/${q}/resolve`, { upTo: g.upTo })).body.resolved, 2); const left = (await ed.c.get(L)).body.items.find((i: any) => i.questionId === q); assert.deepEqual(left.reports.map((i: any) => i.note), ['chegou depois']);
    assert.deepEqual(JSON.parse(one("SELECT detail d FROM audit_log WHERE action = 'question_report.resolve'").d), { count: 2 });
    s.db.prepare("INSERT INTO teacher_subjects (user_id, subject_id) SELECT ?, t.subject_id FROM questions q JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id WHERE q.id = ?").run(prof.id, q); assert.equal((await prof.c.post(`${L}/${q}/resolve`, { upTo: left.upTo })).status, 200); assert.equal((await prof.c.post(`${L}/${q}/resolve`, { upTo: left.upTo })).status, 404);
    assert.equal((await x.c.post(`/api/questions/${q}/reports`, { reason: 'typo' })).status, 204, 'depois de encerrado, pode avisar de novo');
  });
});

it('nome: valida, grava e vale para a própria conta', async () => {
  const a = await person('nome@t.com'); for (const bad of [{}, { name: '  ' }, { name: 'a'.repeat(81) }, { name: 'Ok', role: 'admin' }]) assert.equal((await a.c.put('/api/me/profile', bad)).status, 400);
  assert.equal((await a.c.put('/api/me/profile', { name: '  Ana Clara ' })).body.name, 'Ana Clara'); const me = (await a.c.get('/api/auth/me')).body.user; assert.equal(me.name, 'Ana Clara'); assert.equal(me.role, 'student'); assert.equal((await new Client(s.baseUrl).put('/api/me/profile', { name: 'x' })).status, 401);
});
