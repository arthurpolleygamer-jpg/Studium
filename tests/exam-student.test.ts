import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { createNodeIn } from '../src/server/modules/curriculum/nodes';
import { sign } from '../src/server/modules/billing/signing';
import { Client, seedLegacyContent, startServer, type TestServer } from './helpers';

const PASS = 'senha-forte-123'; const SECRET = 'segredo-de-teste-com-mais-de-16'; let now: Date; let s: TestServer; let Q: number[]; let E: number; let up = false;
const T0 = new Date('2026-12-20T15:00:00Z'); const at = (min: number, sec = 0) => { now = new Date(T0.getTime() + min * 60_000 + sec * 1000); };
const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any; const all = (sql: string, ...a: any[]) => (s.db.prepare(sql).all(...a) as any[]).map((r) => ({ ...r }));
const right = (q: number) => one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q).p as number; const wrong = (q: number) => (right(q) + 1) % 4;
async function person(email: string) { const c = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: 'P', email, password: PASS, timezone: 'America/Manaus' })).status, 201); await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 5 }); return { c, id: one('SELECT id FROM users WHERE email = ?', email).id as number }; }
function exam(questions: number[], minutes = 30, status = 'published') { const id = Number(s.db.prepare("INSERT INTO exams (title, description, duration_minutes, status) VALUES ('Simulado', 'd', ?, ?)").run(minutes, status).lastInsertRowid); questions.forEach((q, i) => s.db.prepare('INSERT INTO exam_questions (exam_id, position, question_id) VALUES (?, ?, ?)').run(id, i, q)); return id; }
async function boot(cfg = {}) { if (up) await s.close(); at(0); s = await startServer(cfg, () => now); up = true; Q = all("SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id ORDER BY t.subject_id DESC, q.id LIMIT 200").map((r) => r.id); const last = all('SELECT q.id, t.subject_id s FROM questions q JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id ORDER BY q.id'); const m = last.filter((r) => r.s === last[0].s).map((r) => r.id); const o = last.filter((r) => r.s !== last[0].s).map((r) => r.id); Q = [m[0], o[0], m[1], m[2]]; E = exam(Q); }
const begin = async (c: Client, e = E) => (await c.post(`/api/exams/${e}/attempts`)).body.attemptId as number; const put = (c: Client, a: number, questionId: number, position: number | null, flagged = false) => c.put(`/api/exam-attempts/${a}/answers`, { questionId, position, flagged });
beforeEach(() => boot()); afterEach(async () => { await s.close(); up = false; });

describe('simulado: prova', () => {
  it('ordem do simulado, sem gabarito em nenhuma resposta antes do fim; começar de novo devolve a mesma prova', async () => {
    const { c } = await person('a@t.com'); const l = (await c.get('/api/exams')).body; assert.equal(l.locked, false); assert.deepEqual([l.items[0].questionCount, l.items[0].durationMinutes, l.items[0].open, l.items[0].history], [4, 30, null, []]);
    const a = await begin(c); at(5); assert.equal(await begin(c), a); const r = (await c.get(`/api/exam-attempts/${a}`)).body; assert.equal(r.state, 'open'); assert.deepEqual(r.session.questions.map((q: any) => q.id), Q); assert.equal(Date.parse(r.session.deadlineAt) - Date.parse(r.session.serverNow), 25 * 60_000, 'recomeçar não renova o prazo');
    const p = await put(c, a, Q[0]!, right(Q[0]!)); assert.equal(p.status, 204); const raw = JSON.stringify((await c.get(`/api/exam-attempts/${a}`)).body); for (const q of Q) assert.ok(!raw.includes(one('SELECT explanation e FROM questions WHERE id = ?', q).e)); assert.doesNotMatch(raw, /correct|explanation/i);
  });
  it('mudar, apagar e marcar; nota, brancos, áreas, XP e efeitos (revisão, dia, domínio) só no fim', async () => {
    const { c, id } = await person('a@t.com'); const a = await begin(c); await put(c, a, Q[0]!, wrong(Q[0]!)); await put(c, a, Q[0]!, right(Q[0]!), true); await put(c, a, Q[1]!, wrong(Q[1]!)); await put(c, a, Q[2]!, right(Q[2]!)); await put(c, a, Q[2]!, null); at(12);
    assert.deepEqual((await c.get(`/api/exam-attempts/${a}`)).body.session.answers.map((x: any) => [x.position, x.flagged]), [[right(Q[0]!), true], [wrong(Q[1]!), false], [null, false], [null, false]]);
    assert.deepEqual([one('SELECT COUNT(*) n FROM answer_events').n, one('SELECT COUNT(*) n FROM review_items').n, one('SELECT COUNT(*) n FROM study_days').n], [0, 0, 0]);
    const r = (await c.post(`/api/exam-attempts/${a}/finish`)).body; assert.deepEqual([r.correct, r.total, r.blank, r.annulled, r.percent, r.timeout, r.secondsUsed, r.xpEarned], [1, 4, 2, 0, 25, false, 720, 10]);
    assert.deepEqual(r.items.map((i: any) => i.status), ['right', 'wrong', 'blank', 'blank']); assert.equal(r.items[2].selected, null); assert.deepEqual(r.subjects.map((x: any) => [x.correct, x.total]), [[1, 3], [0, 1]]);
    assert.deepEqual(all('SELECT question_id q, source s, is_correct c, local_date d FROM answer_events ORDER BY id'), [{ q: Q[0], s: 'exam', c: 1, d: '2026-12-20' }, { q: Q[1], s: 'exam', c: 0, d: '2026-12-20' }], 'em branco não é evidência'); assert.equal(one('SELECT answers a FROM study_days WHERE user_id = ?', id).a, 2); assert.equal(one('SELECT COUNT(*) n FROM review_items').n, 2);
    const again = (await c.post(`/api/exam-attempts/${a}/finish`)).body; assert.deepEqual(again, r, 'entregar duas vezes não muda nada'); assert.equal(one('SELECT COUNT(*) n FROM answer_events').n, 2); assert.equal((await put(c, a, Q[3]!, 0)).body.error.code, 'exam_over');
    const b = await begin(c); assert.notEqual(b, a); await put(c, b, Q[0]!, right(Q[0]!)); assert.equal((await c.post(`/api/exam-attempts/${b}/finish`)).body.xpEarned, 0, 'repetir não dá XP de novo'); assert.equal((await c.get('/api/exams')).body.items[0].history.length, 2);
  });
  it('prazo do servidor: aceita até 5 s depois, recusa em seguida; vencida fecha com a data do prazo, mesmo aberta dias depois', async () => {
    const { c, id } = await person('a@t.com'); const a = await begin(c); await put(c, a, Q[0]!, right(Q[0]!)); at(30, 4); assert.equal((await put(c, a, Q[1]!, right(Q[1]!))).status, 204); at(30, 6); assert.equal((await put(c, a, Q[2]!, right(Q[2]!))).status, 409);
    at(3 * 24 * 60); const t = (await c.get('/api/today')).body; assert.equal(t.openExam, null); assert.equal(one('SELECT day d FROM study_days WHERE user_id = ?', id).d, '2026-12-20'); const r = (await c.get(`/api/exam-attempts/${a}`)).body; assert.equal(r.state, 'finished'); assert.deepEqual([r.result.timeout, r.result.correct, r.result.secondsUsed, r.result.finishedAt], [true, 2, 1800, '2026-12-20T15:30:00.000Z']);
    const b = await person('b@t.com'); const x = await begin(b.c); await put(b.c, x, Q[0]!, right(Q[0]!)); now = new Date(now.getTime() + 60 * 60_000); assert.equal((await b.c.get('/api/exams')).body.items[0].history[0].correct, 1, 'a lista também encerra a vencida');
  });
  it('Hoje avisa a prova em andamento; dados inválidos, questão de fora e prova alheia são recusados', async () => {
    const { c } = await person('a@t.com'); const a = await begin(c); assert.equal((await c.get('/api/today')).body.openExam.attemptId, a); const other = await person('b@t.com');
    for (const r of [await other.c.get(`/api/exam-attempts/${a}`), await put(other.c, a, Q[0]!, 0), await other.c.post(`/api/exam-attempts/${a}/finish`)]) assert.equal(r.status, 404); assert.equal((await new Client(s.baseUrl).get(`/api/exam-attempts/${a}`)).status, 401);
    const out = one(`SELECT id FROM questions WHERE id NOT IN (${Q.join()}) LIMIT 1`).id; assert.equal((await put(c, a, out, 0)).status, 400); assert.equal((await put(c, a, Q[0]!, 7)).status, 400); assert.equal((await c.put(`/api/exam-attempts/${a}/answers`, { questionId: Q[0], position: 0, flagged: false, isCorrect: true })).status, 400); assert.equal((await c.post('/api/exams/999/attempts')).status, 404);
  });
  it('editar o simulado não muda a prova em andamento; questão despublicada no meio é anulada; simulado arquivado some, mas dá para terminar', async () => {
    const { c } = await person('a@t.com'); const a = await begin(c); await put(c, a, Q[0]!, right(Q[0]!)); await put(c, a, Q[1]!, right(Q[1]!)); s.db.prepare('DELETE FROM exam_questions WHERE exam_id = ? AND question_id <> ?').run(E, Q[3]!); assert.equal((await c.get(`/api/exam-attempts/${a}`)).body.session.questions.length, 4);
    s.db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(Q[1]!); s.db.prepare("UPDATE exams SET status = 'archived' WHERE id = ?").run(E); assert.equal((await c.get(`/api/exam-attempts/${a}`)).body.session.questions.length, 3); assert.equal((await c.get('/api/exams')).body.items.length, 0);
    const r = (await c.post(`/api/exam-attempts/${a}/finish`)).body; assert.deepEqual([r.correct, r.total, r.annulled, r.blank, r.items[1].status], [1, 3, 1, 2, 'annulled']);
  });
  it('só aparece simulado publicado e inteiro do objetivo da pessoa', async () => {
    const { c } = await person('a@t.com'); exam(Q, 30, 'archived'); const g = one("SELECT id FROM goals WHERE slug <> 'enem' LIMIT 1").id; const sj = createNodeIn(s.db, null, { parentId: null, nodeType: 'disciplina', slug: 'x', name: 'X' }); const tp = createNodeIn(s.db, null, { parentId: sj, nodeType: 'topico', slug: 'x', name: 'X' }); void g; const ls = Number(s.db.prepare("INSERT INTO lessons (topic_id, slug, title, summary, position, xp_reward) VALUES (?, 'x', 'X', 's', 1, 10)").run(tp).lastInsertRowid); const q = Number(s.db.prepare("INSERT INTO questions (key, lesson_id, position, prompt, explanation, difficulty, source) VALUES ('x.1', ?, 1, 'p', 'e', 'facil', 's')").run(ls).lastInsertRowid);
    const mixed = exam([Q[0]!, q]); const items = (await c.get('/api/exams')).body.items; assert.deepEqual(items.map((i: any) => i.id), [E]); assert.equal((await c.post(`/api/exams/${mixed}/attempts`)).status, 404);
  });
  it('reportar questão do simulado só depois de entregar', async () => { const { c } = await person('a@t.com'); const a = await begin(c); const rep = () => c.post(`/api/questions/${Q[0]}/reports`, { reason: 'typo' }); assert.equal((await rep()).status, 404); await c.post(`/api/exam-attempts/${a}/finish`); assert.equal((await rep()).status, 204); });
});

describe('simulado: plano', () => {
  it('com vendas abertas exige Plus para começar; quem começou termina mesmo sem plano; com vendas fechadas é livre', async () => {
    await boot({ billingProvider: 'fake', billingWebhookSecret: SECRET }); const { c, id } = await person('a@t.com'); assert.equal((await c.get('/api/exams')).body.locked, true); assert.equal((await c.post(`/api/exams/${E}/attempts`)).body.error.code, 'plan_required'); assert.equal(one('SELECT COUNT(*) n FROM attempts').n, 0);
    s.db.prepare("INSERT INTO prices (plan_slug, interval, amount_cents, currency, valid_from) VALUES ('plus', 'month', 1990, 'BRL', '2026-12-01T00:00:00.000Z')").run(); await c.post('/api/billing/checkout', { planSlug: 'plus', interval: 'month' }); const raw = JSON.stringify({ id: 'e1', type: 'checkout.completed', checkoutRef: one('SELECT checkout_ref r FROM subscriptions').r, providerSubRef: 'sub', periodEnd: '2026-12-20T15:10:00.000Z' }); await new Client(s.baseUrl).raw('POST', '/api/billing/webhook/fake', { body: new TextEncoder().encode(raw), headers: { 'Content-Type': 'application/json', 'Studium-Signature': sign(SECRET, raw, now.getTime() / 1000) } });
    assert.equal((await c.get('/api/exams')).body.locked, false); const a = await begin(c); at(15); assert.equal((await c.get('/api/exams')).body.locked, true, 'plano venceu'); assert.equal((await put(c, a, Q[0]!, right(Q[0]!))).status, 204); assert.equal((await c.post(`/api/exam-attempts/${a}/finish`)).body.correct, 1); void id;
  });
});

it('migração 0019 preserva o histórico de respostas e passa a aceitar simulado', () => {
  const db = openDb(':memory:'); migrate(db, migrations.filter((m) => m.id < '0005')); seedLegacyContent(db); migrate(db, migrations.filter((m) => m.id < '0019')); db.exec("INSERT INTO users (id, email, name, password_hash) VALUES (1, 'a', 'A', 'h')"); const q = (db.prepare('SELECT q.id, l.topic_id t FROM questions q JOIN lessons l ON l.id = q.lesson_id LIMIT 1').get() as any);
  const ins = (src: string, sid: number) => db.prepare("INSERT INTO answer_events (user_id, question_id, topic_id, source, source_id, is_correct, difficulty, confidence, elapsed_ms, local_date, answered_at, prev_event_at) VALUES (1, ?, ?, ?, ?, 1, 'facil', 'chute', 5, 'd', 'a', 'p')").run(q.id, q.t, src, sid); ins('lesson', 5); assert.throws(() => ins('exam', 1), /CHECK/); const before = (db.prepare('SELECT * FROM answer_events').all() as any[]).map((r) => ({ ...r })); migrate(db, migrations.filter((m) => m.id < '0022')); assert.deepEqual((db.prepare('SELECT * FROM answer_events').all() as any[]).map((r) => ({ ...r })), before.map((r) => ({ ...r, option_count: 4 })), '0020: o passado conta como 4 alternativas'); ins('exam', 1); assert.throws(() => ins('exam', 1), /UNIQUE/); assert.throws(() => ins('x', 9), /CHECK/); db.close();
});
