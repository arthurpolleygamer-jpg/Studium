import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { Client, seedLegacyContent, startServer, type TestServer } from './helpers';

let srv: TestServer;
let ana: Client;
let now: Date;
const day = (n: number) => (now = new Date(`2026-11-${String(26 + n).padStart(2, '0')}T15:00:00Z`));
const rows = (sql = 'SELECT * FROM answer_events ORDER BY id') => srv.db.prepare(sql).all().map((r) => ({ ...(r as any) }));
const right = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=1').get(q) as any).p;
const wrong = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=0 ORDER BY position').get(q) as any).p;

async function setup() {
  await ana.post('/api/auth/register', { name: 'A', email: 'a@x.co', password: 'senha-forte-1', timezone: 'America/Boa_Vista' });
  await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
  const lid = (await ana.get('/api/trail')).body.next.lessonId;
  return (await ana.post(`/api/lessons/${lid}/attempts`)).body;
}

beforeEach(async () => {
  day(0);
  srv = await startServer({}, () => now);
  ana = new Client(srv.baseUrl);
});
afterEach(() => srv.close());

describe('registro de respostas: lição', () => {
  it('grava um evento por resposta, com tópico, dificuldade e dia local', async () => {
    const st = await setup();
    const q = st.questions[0];
    await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: right(q.id) });
    const [e] = rows();
    const meta = srv.db.prepare('SELECT l.topic_id t, q.difficulty d FROM questions q JOIN lessons l ON l.id=q.lesson_id WHERE q.id=?').get(q.id) as any;
    assert.deepEqual(
      [e.user_id, e.question_id, e.topic_id, e.source, e.is_correct, e.difficulty, e.local_date, e.confidence, e.elapsed_ms, e.prev_event_at],
      [1, q.id, meta.t, 'lesson', 1, meta.d, '2026-11-26', null, null, null],
    );
    assert.equal(e.answered_at, now.toISOString());
  });

  it('guarda confiança e tempo quando informados', async () => {
    const st = await setup();
    const [q1, q2] = st.questions;
    await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q1.id, position: right(q1.id), confidence: 'chute', elapsedMs: 8123 });
    await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q2.id, position: wrong(q2.id), confidence: 'certeza' });
    const [a, b] = rows();
    assert.deepEqual([a.confidence, a.elapsed_ms, b.confidence, b.elapsed_ms, b.is_correct], ['chute', 8123, 'certeza', null, 0]);
  });

  it('reenvio não duplica o evento nem altera os sinais originais', async () => {
    const st = await setup();
    const q = st.questions[0];
    const url = `/api/attempts/${st.attemptId}/answers`;
    await ana.post(url, { questionId: q.id, position: right(q.id), confidence: 'duvida' });
    await ana.post(url, { questionId: q.id, position: wrong(q.id), confidence: 'certeza', elapsedMs: 1 });
    const ev = rows();
    assert.equal(ev.length, 1);
    assert.deepEqual([ev[0].confidence, ev[0].elapsed_ms, ev[0].is_correct], ['duvida', null, 1]);
  });

  it('recusa sinais inválidos sem gravar nada', async () => {
    const st = await setup();
    const q = st.questions[0];
    const url = `/api/attempts/${st.attemptId}/answers`;
    const bad: any[] = [{ confidence: 'sei lá' }, { confidence: 1 }, { elapsedMs: -1 }, { elapsedMs: 3_600_001 }, { elapsedMs: 1.5 }, { elapsedMs: '9' }];
    for (const extra of bad) {
      const r = await ana.post(url, { questionId: q.id, position: right(q.id), ...extra });
      assert.equal(r.status, 400, JSON.stringify(extra));
    }
    assert.equal(rows().length, 0);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM answers').get() as any).c, 0);
  });

  it('prev_event_at aponta para o contato anterior com a MESMA questão', async () => {
    const st = await setup();
    const [q1, q2] = st.questions;
    const url = `/api/attempts/${st.attemptId}/answers`;
    await ana.post(url, { questionId: q1.id, position: wrong(q1.id) });
    await ana.post(url, { questionId: q2.id, position: right(q2.id) });
    const t0 = now.toISOString();
    for (const q of [q1, q2]) await ana.post(url, { questionId: q.id, position: 0 }); // reenvios: sem evento
    await ana.post(`/api/attempts/${st.attemptId}/finish`).catch(() => null);
    day(1); // revisão no dia seguinte: q1 errada venceu
    const r = await ana.post('/api/review/answers', { questionId: q1.id, position: right(q1.id), confidence: 'duvida', elapsedMs: 4000 });
    assert.equal(r.status, 200);
    const ev = rows();
    assert.equal(ev.length, 3);
    assert.deepEqual([ev[2].source, ev[2].prev_event_at, ev[2].local_date, ev[2].confidence, ev[2].elapsed_ms], ['review', t0, '2026-11-27', 'duvida', 4000]);
    assert.equal(ev[1].prev_event_at, null); // q2 nunca tinha sido respondida antes
  });
});

describe('registro de respostas: revisão', () => {
  async function dueReview() {
    const st = await setup();
    const q = st.questions[0];
    await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: wrong(q.id) });
    day(1);
    return q;
  }

  it('grava evento de origem "review", na tentativa do dia, com o que a revisão fez no calendário', async () => {
    const q = await dueReview();
    await ana.post('/api/review/answers', { questionId: q.id, position: right(q.id) });
    const e = rows("SELECT * FROM answer_events WHERE source='review'")[0];
    const t = srv.db.prepare("SELECT id, local_date d FROM attempts WHERE kind = 'review'").all() as any[]; assert.equal(t.length, 1);
    const r = srv.db.prepare('SELECT * FROM answer_reviews').all() as any[]; assert.equal(r.length, 1);
    assert.deepEqual([e.attempt_id, e.is_correct, e.local_date, e.id], [t[0].id, 1, t[0].d, r[0].answer_id]);
  });

  it('reenvio no mesmo dia não duplica o evento', async () => {
    const q = await dueReview();
    await ana.post('/api/review/answers', { questionId: q.id, position: right(q.id) });
    await ana.post('/api/review/answers', { questionId: q.id, position: wrong(q.id), confidence: 'chute' });
    assert.equal(rows("SELECT * FROM answer_events WHERE source='review'").length, 1);
  });

  it('sinais inválidos na revisão são recusados', async () => {
    const q = await dueReview();
    assert.equal((await ana.post('/api/review/answers', { questionId: q.id, position: 0, confidence: 'x' })).status, 400);
    assert.equal((await ana.post('/api/review/answers', { questionId: q.id, position: 0, elapsedMs: -5 })).status, 400);
    assert.equal(rows("SELECT * FROM answer_events WHERE source='review'").length, 0);
  });
});

describe('integridade', () => {
  it('é só de acréscimo na prática: resposta e evento sempre andam juntos', async () => {
    const st = await setup();
    for (const q of st.questions) await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: right(q.id) });
    const a = (srv.db.prepare('SELECT COUNT(*) c FROM answers').get() as any).c;
    assert.equal(rows().length, a);
    assert.equal(a, 4);
  });

  it('o banco recusa duplicar a mesma origem e valores fora do domínio', async () => {
    const st = await setup();
    const q = st.questions[0];
    await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: right(q.id) });
    const e = srv.db.prepare('SELECT * FROM answers').get() as any;
    const ins = (over: Record<string, unknown>) => {
      const v = { ...e, ...over };
      delete v.id;
      const cols = Object.keys(v);
      srv.db.prepare(`INSERT INTO answers (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...(Object.values(v) as any));
    };
    assert.throws(() => ins({}), /UNIQUE/);
    assert.throws(() => ins({ question_id: st.questions[1].id, confidence: 'x' }), /CHECK/);
    assert.throws(() => ins({ question_id: st.questions[1].id, elapsed_ms: -1 }), /CHECK/);
    assert.throws(() => ins({ question_id: st.questions[1].id, difficulty: 'x' }), /CHECK/);
    assert.throws(() => ins({ question_id: st.questions[1].id, response: null }), /CHECK/, 'resposta que vale nunca é vazia');
    assert.throws(() => ins({ question_id: st.questions[1].id, format: 'x' }), /FOREIGN KEY/);
  });
});

describe('migração 0005: preenche o histórico anterior', () => {
  it('converte respostas de lição e de revisão já existentes, preservando a ordem e prev_event_at', () => {
    const db = openDb(':memory:');
    migrate(db, migrations.slice(0, 4)); // estado do banco antes do registro de eventos
    seedLegacyContent(db);
    db.prepare("INSERT INTO users (email, name, password_hash, timezone) VALUES ('h@x.co','H','x','UTC')").run();
    const q = db.prepare('SELECT id FROM questions ORDER BY id LIMIT 2').all() as { id: number }[];
    const lesson = (db.prepare('SELECT lesson_id l FROM questions WHERE id = ?').get(q[0]!.id) as any).l;
    db.prepare('INSERT INTO lesson_attempts (user_id, lesson_id) VALUES (1, ?)').run(lesson);
    const ans = db.prepare('INSERT INTO attempt_answers (attempt_id, question_id, selected_position, is_correct, answered_at) VALUES (1, ?, 0, ?, ?)');
    ans.run(q[0]!.id, 0, '2026-11-20T10:00:00.000Z');
    ans.run(q[1]!.id, 1, '2026-11-20T10:01:00.000Z');
    db.prepare(
      `INSERT INTO review_answers (user_id, question_id, local_date, selected_position, is_correct, box_before, box_after, due_date_after, answered_at)
       VALUES (1, ?, '2026-11-21', 0, 1, 0, 1, '2026-11-24', '2026-11-21T09:00:00.000Z')`,
    ).run(q[0]!.id);

    assert.deepEqual(migrate(db, migrations.filter((m) => m.id < '0022')).applied.slice(0, 1), ['0005_answer_events']);
    const ev = (db.prepare('SELECT * FROM answer_events ORDER BY answered_at').all() as any[]).map((r) => ({ ...r }));
    assert.equal(ev.length, 3);
    assert.deepEqual(ev.map((e) => [e.source, e.is_correct, e.local_date]), [
      ['lesson', 0, '2026-11-20'], ['lesson', 1, '2026-11-20'], ['review', 1, '2026-11-21'],
    ]);
    assert.deepEqual(ev.map((e) => e.prev_event_at), [null, null, '2026-11-20T10:00:00.000Z']);
    assert.ok(ev.every((e) => e.topic_id > 0 && e.difficulty));
    assert.deepEqual(migrate(db, migrations.filter((m) => m.id < '0022')).applied, []); // idempotente
    db.close();
  });
});
