/** Auditoria da revisão espaçada (Issue #23): casos extremos e fluxos. Fixa o comportamento ATUAL; não define regra nova. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { SRS } from '../src/server/modules/pedagogy/config';
import { scheduleAfterAnswer } from '../src/server/modules/review/agenda';
import { initialStability, intervalFor, nextState, retrievability } from '../src/server/modules/review/schedule';
import { Client, startServer, type TestServer } from './helpers';

const base = { stability: 10, lapses: 0, elapsedDays: 10, correct: true, confidence: 'certeza' as const, difficulty: 'medio' as const };

describe('casos extremos do modelo (funções puras)', () => {
  it('intervalo: mínimo 1 dia, teto de 365, inteiro; multiplicador respeita a escala', () => {
    assert.equal(intervalFor(0.0001), 1);
    assert.equal(intervalFor(1e9), SRS.maxIntervalDays);
    assert.equal(intervalFor(100, 2), 200);
    assert.equal(intervalFor(100, 0.5), 50);
    assert.equal(intervalFor(400, 2), SRS.maxIntervalDays);
    for (const s of [1, 1.4, 1.5, 2.49, 33.3]) assert.ok(Number.isInteger(intervalFor(s)));
  });

  it('retenção: tempo negativo vale 100%; nunca sai de [0, 1]', () => {
    assert.equal(retrievability(-5, 10), 1);
    assert.equal(retrievability(0, 10), 1);
    const far = retrievability(1e6, 1);
    assert.ok(far >= 0 && far < 1e-9);
  });

  it('resposta muito atrasada: o ganho é limitado (×3 no máximo) e acerto nunca reduz a estabilidade', () => {
    const late = nextState({ ...base, elapsedDays: 10_000 });
    assert.equal(late.stability, 10 * (1 + SRS.growth.relGainMax));
    assert.ok(late.retrievabilityAtReview < 1e-9);
  });

  it('resposta no mesmo instante (R = 100%): ganho mínimo, positivo', () => {
    const n = nextState({ ...base, elapsedDays: 0 });
    assert.ok(Math.abs(n.stability - 10 * (1 + SRS.growth.relGainMin)) < 1e-9);
  });

  it('erro: estabilidade × 0,3, com piso de 1 dia; conta uma recaída; ignora o atraso', () => {
    assert.equal(nextState({ ...base, correct: false, stability: 100 }).stability, 30);
    assert.equal(nextState({ ...base, correct: false, stability: 2 }).stability, SRS.fail.minStability);
    assert.equal(nextState({ ...base, correct: false, elapsedDays: 1 }).stability, nextState({ ...base, correct: false, elapsedDays: 500 }).stability);
    assert.equal(nextState({ ...base, correct: false, lapses: 4 }).lapses, 5);
  });

  it('penalidade por recaídas para no teto (lapseCap)', () => {
    const at = (lapses: number) => nextState({ ...base, lapses }).stability;
    assert.equal(at(SRS.growth.lapseCap), at(SRS.growth.lapseCap + 50));
    assert.ok(at(0) > at(SRS.growth.lapseCap));
  });

  it('a estabilidade em si NÃO tem teto: só o intervalo é limitado a 365 dias', () => {
    let s = 300;
    for (let i = 0; i < 5; i++) s = nextState({ ...base, stability: s, elapsedDays: intervalFor(s) }).stability;
    assert.ok(s > 365 * 2, `estabilidade ${s} segue crescendo`);
    assert.equal(intervalFor(s), 365);
  });

  it('trajetória de quem acerta sempre, no dia, com certeza (documentada em docs/revisao-espacada.md)', () => {
    const run = (difficulty: 'facil' | 'medio' | 'dificil') => {
      let s = initialStability(true, 'certeza'); const out = [intervalFor(s)];
      for (let i = 0; i < 7; i++) { s = nextState({ ...base, stability: s, elapsedDays: intervalFor(s), difficulty }).stability; out.push(intervalFor(s)); }
      return out;
    };
    assert.deepEqual(run('facil'), [3, 7, 15, 32, 70, 152, 331, 365]);
    assert.deepEqual(run('medio'), [3, 6, 12, 24, 48, 96, 192, 365]);
    assert.deepEqual(run('dificil'), [3, 5, 9, 17, 30, 54, 97, 175]);
  });
});

describe('fluxos (API + banco)', () => {
  let srv: TestServer; let c: Client; let now: Date;
  const day = (n: number) => (now = new Date(`2026-11-${String(26 + n).padStart(2, '0')}T15:00:00Z`));
  const row = (uid: number, q: number) => srv.db.prepare('SELECT stability, interval_days, due_date, lapses, reps, last_reviewed_on FROM review_items WHERE user_id = ? AND question_id = ?').get(uid, q) as any;
  const right = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=1').get(q) as any).p;

  async function setup() {
    const r = await c.post('/api/auth/register', { name: 'Aluno', email: 'a@x.co', password: 'senha-forte-1', timezone: 'America/Boa_Vista' });
    await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    const lid = (await c.get('/api/trail')).body.next.lessonId;
    const st = (await c.post(`/api/lessons/${lid}/attempts`)).body;
    const q = st.questions[0].id as number;
    await c.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q, position: right(q) });
    return { uid: r.body.user.id as number, q };
  }

  beforeEach(async () => { day(0); srv = await startServer({}, () => now); c = new Client(srv.baseUrl); });
  afterEach(() => srv.close());

  it('revisão muito atrasada: o tempo conta desde a última revisão, o ganho é limitado e a observação guarda o atraso', async () => {
    const { uid, q } = await setup(); // acerto seguro: estabilidade 3, vence em 29/11
    now = new Date('2027-02-24T15:00:00Z'); // 90 dias depois
    const r = await c.post('/api/review/answers', { questionId: q, position: right(q) });
    assert.equal(r.status, 200);
    const it = row(uid, q);
    const d = (srv.db.prepare('SELECT difficulty FROM questions WHERE id = ?').get(q) as any).difficulty as 'facil' | 'medio' | 'dificil';
    assert.ok(Math.abs(it.stability - 3 * (1 + SRS.growth.relGainMax / SRS.growth.difficulty[d])) < 1e-9, 'ganho no teto (relGainMax), dividido pela dificuldade');
    const o = srv.db.prepare('SELECT elapsed_days, stability_before FROM srs_observations WHERE user_id = ? AND question_id = ?').get(uid, q) as any;
    assert.equal(o.elapsed_days, 90); assert.equal(o.stability_before, 3);
  });

  it('agenda: mesma resposta duas vezes no mesmo dia não muda nada (idempotente)', async () => {
    const { uid, q } = await setup();
    const before = row(uid, q);
    const again = scheduleAfterAnswer(srv.db, { userId: uid, questionId: q, correct: false, confidence: null, today: '2026-11-26', now });
    assert.equal(again.changed, false);
    assert.deepEqual(row(uid, q), before);
  });

  it('relógio/fuso para trás (hoje anterior à última revisão): não reagenda e não grava observação inválida', async () => {
    const { uid, q } = await setup();
    const before = row(uid, q);
    const r = scheduleAfterAnswer(srv.db, { userId: uid, questionId: q, correct: false, confidence: null, today: '2026-11-20', now });
    assert.equal(r.changed, false);
    assert.deepEqual(row(uid, q), before);
    assert.equal((srv.db.prepare('SELECT COUNT(*) n FROM srs_observations').get() as any).n, 0);
  });

  it('questão despublicada sai da fila, mantém a agenda; ao republicar volta vencida, sem perder o histórico', async () => {
    const { uid, q } = await setup();
    day(5);
    assert.ok((await c.get('/api/review')).body.items.some((i: any) => i.question.id === q));
    const before = row(uid, q);
    srv.db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(q);
    assert.ok(!(await c.get('/api/review')).body.items.some((i: any) => i.question.id === q));
    assert.equal((await c.post('/api/review/answers', { questionId: q, position: right(q) })).status, 404);
    assert.deepEqual(row(uid, q), before, 'agenda intacta');
    srv.db.prepare("UPDATE questions SET status = 'published' WHERE id = ?").run(q);
    assert.ok((await c.get('/api/review')).body.items.some((i: any) => i.question.id === q), 'volta vencida');
    assert.ok((srv.db.prepare('SELECT COUNT(*) n FROM answers WHERE question_id = ?').get(q) as any).n >= 1, 'respostas antigas preservadas');
  });

  it('o dia do aluno decide o vencimento: mesmo instante UTC, fusos diferentes, filas diferentes', async () => {
    const { q } = await setup(); // vence em 29/11
    now = new Date('2026-11-29T02:00:00Z'); // 28/11 22:00 em Boa Vista (UTC−4)
    assert.ok(!(await c.get('/api/review')).body.items.some((i: any) => i.question.id === q));
    now = new Date('2026-11-29T05:00:00Z'); // 29/11 01:00 em Boa Vista
    assert.ok((await c.get('/api/review')).body.items.some((i: any) => i.question.id === q));
  });
});
