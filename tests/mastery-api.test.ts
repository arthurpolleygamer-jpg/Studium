import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Client, startServer, type TestServer } from './helpers';

let srv: TestServer;
let ana: Client;
let now: Date;
const day = (n: number) => (now = new Date(`2026-11-${String(26 + n).padStart(2, '0')}T15:00:00Z`));
const right = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=1').get(q) as any).p;
const wrong = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=0 ORDER BY position').get(q) as any).p;

async function signup(c: Client, email: string) {
  await c.post('/api/auth/register', { name: 'A', email, password: 'senha-forte-1', timezone: 'America/Boa_Vista' });
  await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
}
async function playNext(c: Client, allRight = true) {
  const lid = (await c.get('/api/trail')).body.next.lessonId;
  const st = (await c.post(`/api/lessons/${lid}/attempts`)).body;
  for (const q of st.questions) await c.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: allRight ? right(q.id) : wrong(q.id) });
  await c.post(`/api/attempts/${st.attemptId}/finish`);
  return st;
}
const topic = async (c: Client, slug: string) => (await c.get('/api/mastery')).body.topics.find((t: any) => t.slug === slug);

beforeEach(async () => {
  day(0);
  srv = await startServer({}, () => now);
  ana = new Client(srv.baseUrl);
});
afterEach(() => srv.close());

describe('GET /api/mastery', () => {
  it('exige login e objetivo', async () => {
    assert.equal((await new Client(srv.baseUrl).get('/api/mastery')).status, 401);
    const c = new Client(srv.baseUrl);
    await c.post('/api/auth/register', { name: 'A', email: 'n@x.co', password: 'senha-forte-1' });
    assert.equal((await c.get('/api/mastery')).body.error.code, 'no_goal');
  });

  it('usuário novo: tudo sem evidência, sem números inventados', async () => {
    await signup(ana, 'a@x.co');
    const r = (await ana.get('/api/mastery')).body;
    assert.equal(r.version, 'v2-heuristica');
    assert.equal(r.date, '2026-11-26');
    assert.equal(r.topics.length, 5);
    assert.deepEqual(r.summary, { sem_evidencia: 5, fragil: 0, em_desenvolvimento: 0, consolidado: 0 });
    for (const t of r.topics) {
      assert.equal(t.estimate, null);
      assert.deepEqual([t.evidence.answers, t.evidence.bankSize], [0, 8]);
      assert.equal(t.recency.lastContactDate, null);
      assert.ok(t.reasons.length > 0);
    }
  });

  it('uma lição perfeita num dia ainda não consolida o tópico', async () => {
    await signup(ana, 'a@x.co');
    await playNext(ana);
    const t = await topic(ana, 'razao-proporcao');
    assert.deepEqual([t.state, t.evidence.answers, t.evidence.distinctQuestions, t.evidence.studyDays], ['em_desenvolvimento', 4, 4, 1]);
    assert.equal(t.estimate.observedAccuracy, 1);
    assert.ok(t.estimate.conservative < 1); // 100% observado ≠ domínio total
    assert.equal((await topic(ana, 'porcentagem')).state, 'sem_evidencia');
  });

  it('as duas lições em dias diferentes, sem erro, consolidam o tópico', async () => {
    await signup(ana, 'a@x.co');
    await playNext(ana);
    day(1);
    await playNext(ana);
    const t = await topic(ana, 'razao-proporcao');
    assert.deepEqual([t.state, t.evidence.distinctQuestions, t.evidence.studyDays], ['consolidado', 8, 2]);
    assert.equal((await ana.get('/api/mastery')).body.summary.consolidado, 1);
  });

  it('desempenho ruim vira frágil e as revisões pendentes aparecem no tópico', async () => {
    await signup(ana, 'a@x.co');
    await playNext(ana, false);
    day(2); // erros venceram em 27/11; hoje é 28/11 → atrasadas
    const t = await topic(ana, 'razao-proporcao');
    assert.equal(t.state, 'fragil');
    assert.deepEqual([t.recency.dueNow, t.recency.overdue, t.recency.daysSinceContact], [4, 4, 2]);
    assert.equal(t.recurrence.openErrors, 4);
  });

  it('confiança "chute" informada na resposta enfraquece a evidência', async () => {
    await signup(ana, 'a@x.co');
    const lid = (await ana.get('/api/trail')).body.next.lessonId;
    const st = (await ana.post(`/api/lessons/${lid}/attempts`)).body;
    for (const q of st.questions) await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: right(q.id), confidence: 'chute' });
    const chute = await topic(ana, 'razao-proporcao');

    const bia = new Client(srv.baseUrl);
    await signup(bia, 'b@x.co');
    await playNext(bia);
    const certo = await topic(bia, 'razao-proporcao');
    assert.ok(chute.estimate.conservative < certo.estimate.conservative);
  });

  it('é isolado por usuário e somente leitura', async () => {
    await signup(ana, 'a@x.co');
    await playNext(ana);
    const bia = new Client(srv.baseUrl);
    await signup(bia, 'b@x.co');
    assert.equal((await topic(bia, 'razao-proporcao')).evidence.answers, 0);
    const before = (srv.db.prepare('SELECT (SELECT COUNT(*) FROM answer_events) e, (SELECT COUNT(*) FROM review_items) r, (SELECT COUNT(*) FROM xp_events) x').get() as any);
    for (let i = 0; i < 3; i++) await ana.get('/api/mastery');
    const after = (srv.db.prepare('SELECT (SELECT COUNT(*) FROM answer_events) e, (SELECT COUNT(*) FROM review_items) r, (SELECT COUNT(*) FROM xp_events) x').get() as any);
    assert.deepEqual({ ...after }, { ...before });
  });
});
