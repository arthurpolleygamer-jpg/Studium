import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { addDays } from '../src/server/lib/time';
import { Client, startServer, type TestServer } from './helpers';

let srv: TestServer;
let ana: Client;
let now: Date;
const at = (iso: string) => (now = new Date(iso));
const day = (n: number) => at(`${2026}-11-${String(26 + n).padStart(2, '0')}T15:00:00Z`); // 11:00 em Boa Vista

async function signup(c: Client, email: string, minutes = 10, tz = 'America/Boa_Vista'): Promise<number> {
  const r = await c.post('/api/auth/register', { name: 'Aluno', email, password: 'senha-forte-1', timezone: tz });
  assert.equal(r.status, 201);
  assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: minutes })).status, 200);
  return r.body.user.id;
}
const rightPos = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=1').get(q) as any).p;
const wrongPos = (q: number) => (srv.db.prepare('SELECT position p FROM question_options WHERE question_id=? AND is_correct=0 ORDER BY position').get(q) as any).p;
const firstLesson = async (c: Client) => (await c.get('/api/trail')).body.next.lessonId as number;
const item = (uid: number, q: number) => ({ ...(srv.db.prepare('SELECT stability, interval_days, due_date, lapses FROM review_items WHERE user_id=? AND question_id=?').get(uid, q) as any) });

/** Fórmula de crescimento escrita à mão (independente do código): dificuldade e erros acumulados reduzem o ganho. */
const HARD = { facil: 0.85, medio: 1, dificil: 1.25 } as const;
const grown = (stability: number, elapsed: number, qid: number, lapses: number) => {
  const d = (srv.db.prepare('SELECT difficulty FROM questions WHERE id = ?').get(qid) as any).difficulty as keyof typeof HARD;
  const rel = Math.min(2, Math.max(0.1, (1 - Math.pow(0.9, elapsed / stability)) / 0.1));
  return stability * (1 + rel / (HARD[d] * (1 + 0.1 * Math.min(lapses, 5))));
};

/** Responde a lição; `rights` diz, por índice, se acerta. Não finaliza (a revisão não depende disso). */
async function answerLesson(c: Client, lessonId: number, rights: boolean[]) {
  const st = (await c.post(`/api/lessons/${lessonId}/attempts`)).body;
  for (const [i, q] of st.questions.entries()) {
    if (i >= rights.length) break;
    const r = await c.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: rights[i] ? rightPos(q.id) : wrongPos(q.id) });
    assert.equal(r.status, 200);
  }
  return st;
}

beforeEach(async () => {
  day(0);
  srv = await startServer({}, () => now);
  ana = new Client(srv.baseUrl);
});
afterEach(() => srv.close());

describe('agendamento a partir das lições', () => {
  it('erro volta amanhã (estabilidade 1 dia); acerto seguro volta em 3 dias', async () => {
    const uid = await signup(ana, 'a@x.co');
    const st = await answerLesson(ana, await firstLesson(ana), [true, false, true, false]);
    const [q1, q2] = st.questions;
    assert.deepEqual(item(uid, q1.id), { stability: 3, interval_days: 3, due_date: '2026-11-29', lapses: 0 });
    assert.deepEqual(item(uid, q2.id), { stability: 1, interval_days: 1, due_date: '2026-11-27', lapses: 1 });
  });

  it('a confiança informada muda o ponto de partida: chute e dúvida começam com intervalos menores', async () => {
    const uid = await signup(ana, 'a@x.co');
    const st = (await ana.post(`/api/lessons/${await firstLesson(ana)}/attempts`)).body;
    const [a, b, c] = st.questions;
    for (const [q, confidence] of [[a, 'chute'], [b, 'duvida'], [c, 'certeza']] as const) {
      await ana.post(`/api/attempts/${st.attemptId}/answers`, { questionId: q.id, position: rightPos(q.id), confidence });
    }
    assert.deepEqual([a, b, c].map((q) => item(uid, q.id).interval_days), [1, 2, 3]);
  });

  it('refazer em outro dia: acerto antecipado fortalece só um pouco; erro reinicia', async () => {
    const uid = await signup(ana, 'a@x.co');
    const lid = await firstLesson(ana);
    const st = await answerLesson(ana, lid, [true, true, true, true]);
    await ana.post(`/api/attempts/${st.attemptId}/finish`);
    day(1); // 1 dia depois; a revisão só estava prevista para 3
    const again = await answerLesson(ana, lid, [true, false, true, true]);
    const expected = grown(3, 1, again.questions[0].id, 0); // R = 0,9^(1/3): ainda cedo, ganho pequeno
    const early = item(uid, again.questions[0].id);
    assert.ok(Math.abs(early.stability - expected) < 1e-9, `${early.stability} vs ${expected}`);
    assert.ok(early.stability > 3 && early.stability < 5); // fortaleceu pouco: bem menos que dobrar
    assert.equal(early.interval_days, Math.round(expected));
    assert.equal(early.due_date, addDays('2026-11-27', Math.round(expected)));
    assert.deepEqual(item(uid, again.questions[1].id), { stability: 1, interval_days: 1, due_date: '2026-11-28', lapses: 1 });
  });

  it('segundo contato no MESMO dia não altera a agenda (nem para melhor nem para pior)', async () => {
    const uid = await signup(ana, 'a@x.co');
    const lid = await firstLesson(ana);
    const st = await answerLesson(ana, lid, [false, true, true, true]);
    await ana.post(`/api/attempts/${st.attemptId}/finish`);
    const before = [0, 1].map((i) => item(uid, st.questions[i].id));
    await answerLesson(ana, lid, [true, false]); // refaz logo em seguida: q0 "acerta", q1 "erra"
    assert.deepEqual([0, 1].map((i) => item(uid, st.questions[i].id)), before);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM srs_observations').get() as any).c, 0);
  });
});

describe('fila de revisão', () => {
  it('só traz o que venceu, sem gabarito nem explicação', async () => {
    await signup(ana, 'a@x.co');
    await answerLesson(ana, await firstLesson(ana), [true, false, true, false]);
    let q = (await ana.get('/api/review')).body;
    assert.deepEqual([q.date, q.dueCount, q.items.length], ['2026-11-26', 0, 0]);

    day(1);
    q = (await ana.get('/api/review')).body;
    assert.deepEqual([q.date, q.dueCount, q.items.length], ['2026-11-27', 2, 2]);
    assert.ok(q.items.every((i: any) => i.stabilityDays === 1 && i.question.options.length === 4 && i.topicName));
    const raw = JSON.stringify(q);
    for (const f of ['correct', 'explanation', 'is_correct']) assert.ok(!raw.includes(f), `fila expõe "${f}"`);

    day(3); // as 2 acertadas (3 dias) entram também; a fila ordena por vencimento
    q = (await ana.get('/api/review')).body;
    assert.equal(q.dueCount, 4);
    assert.deepEqual(q.items.map((i: any) => i.dueDate), ['2026-11-27', '2026-11-27', '2026-11-29', '2026-11-29']);
  });

  it('limita a sessão a 20 itens, mas informa o total vencido', async () => {
    const uid = await signup(ana, 'a@x.co');
    const ids = (srv.db.prepare('SELECT id FROM questions ORDER BY id LIMIT 25').all() as any[]).map((r) => r.id);
    for (const id of ids) srv.db.prepare("INSERT INTO review_items (user_id, question_id, stability, interval_days, due_date, last_reviewed_on) VALUES (?, ?, 1, 1, '2026-11-20', '2026-11-19')").run(uid, id);
    const q = (await ana.get('/api/review')).body;
    assert.deepEqual([q.items.length, q.dueCount], [20, 25]);
  });

  it('exige login e objetivo', async () => {
    assert.equal((await new Client(srv.baseUrl).get('/api/review')).status, 401);
    const c = new Client(srv.baseUrl);
    await c.post('/api/auth/register', { name: 'A', email: 'n@x.co', password: 'senha-forte-1' });
    assert.equal((await c.get('/api/review')).body.error.code, 'no_goal');
    assert.equal((await c.get('/api/today')).status, 409);
  });
});

describe('responder a revisão', () => {
  async function dueTomorrow() {
    const uid = await signup(ana, 'a@x.co');
    const st = await answerLesson(ana, await firstLesson(ana), [true, false, true, false]);
    day(1);
    return { uid, wrong: st.questions[1], right: st.questions[0] };
  }

  it('questão que virou discursiva depois de agendada sai da fila e é recusada com 404 (nunca 500)', async () => {
    const { wrong } = await dueTomorrow();
    assert.ok((await ana.get('/api/review')).body.items.some((i: any) => i.question.id === wrong.id), 'antes: está na fila');
    srv.db.prepare("UPDATE questions SET interaction = ? WHERE id = ?").run(JSON.stringify({ format: 'open_text', expected: 'x', criteria: [] }), wrong.id);
    const q = (await ana.get('/api/review')).body;
    assert.ok(!q.items.some((i: any) => i.question.id === wrong.id), 'discursiva não entra na revisão');
    const r = await ana.post('/api/review/answers', { questionId: wrong.id, response: { text: 'minha resposta' } });
    assert.equal(r.status, 404, 'recusada pelo mesmo caminho de "não está na sua revisão", sem 500');
    assert.equal((srv.db.prepare('SELECT COUNT(*) n FROM answers WHERE question_id = ? AND is_correct IS NULL').get(wrong.id) as any).n, 0, 'nada gravado');
  });

  it('acerto: fortalece a memória, dá 5 XP e informa a próxima data', async () => {
    const { uid, wrong } = await dueTomorrow();
    const xpBefore = (await ana.get('/api/me/xp')).body.xp.totalXp;
    const r = await ana.post('/api/review/answers', { questionId: wrong.id, position: rightPos(wrong.id) });
    assert.equal(r.status, 200);
    // estabilidade 1 revisada exatamente 1 dia depois (R = 0,9, ganho relativo 1), reduzida pelo erro anterior
    const expected = grown(1, 1, wrong.id, 1);
    assert.deepEqual([r.body.correct, r.body.xpEarned], [true, 5]);
    assert.equal(r.body.stabilityDays, Math.round(expected * 10) / 10);
    assert.ok(expected > 1.5 && expected < 2); // não dobra: a questão já foi errada uma vez
    assert.equal(r.body.intervalDays, Math.round(expected));
    assert.equal(r.body.nextDueDate, addDays('2026-11-27', Math.round(expected)));
    assert.ok(r.body.explanation.length > 10);
    assert.equal((await ana.get('/api/me/xp')).body.xp.totalXp, xpBefore + 5);
    assert.ok(Math.abs(item(uid, wrong.id).stability - grown(1, 1, wrong.id, 1)) < 1e-9);
    assert.equal((await ana.get('/api/review')).body.dueCount, 1); // sobrou a outra
  });

  it('erro: volta à caixa 0, sem XP, e reaparece só amanhã', async () => {
    const { wrong } = await dueTomorrow();
    const r = await ana.post('/api/review/answers', { questionId: wrong.id, position: wrongPos(wrong.id) });
    assert.deepEqual([r.body.correct, r.body.xpEarned, r.body.stabilityDays, r.body.nextDueDate], [false, 0, 1, '2026-11-28']);
    assert.equal(r.body.correctPosition, rightPos(wrong.id));
  });

  it('revisões bem-sucedidas espaçam cada vez mais, seguindo o modelo (recalculado de forma independente)', async () => {
    const uid = await signup(ana, 'a@x.co');
    const st = await answerLesson(ana, await firstLesson(ana), [true]);
    const q = st.questions[0].id;
    let stability = item(uid, q).stability; // 3
    const intervals: number[] = [item(uid, q).interval_days];
    const difficulty = (srv.db.prepare('SELECT difficulty d FROM questions WHERE id = ?').get(q) as any).d as keyof typeof HARD;
    for (let i = 0; i < 6; i++) {
      at(`${item(uid, q).due_date}T15:00:00Z`);
      const t = intervals[intervals.length - 1]!;
      const r = await ana.post('/api/review/answers', { questionId: q, position: rightPos(q) });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      stability *= 1 + (1 - Math.pow(0.9, t / stability)) / 0.1 / HARD[difficulty]; // fórmula escrita à mão, não importada
      assert.ok(Math.abs(item(uid, q).stability - stability) < 1e-9, `passo ${i}`);
      intervals.push(r.body.intervalDays);
    }
    assert.equal(intervals[0], 3);
    for (let i = 1; i < intervals.length; i++) assert.ok(intervals[i]! > intervals[i - 1]!);
    assert.ok(intervals.at(-1)! <= 365);
  });

  it('registra uma observação por reencontro (não no 1º contato, nem em acerto "chutado")', async () => {
    const uid = await signup(ana, 'a@x.co');
    const st = await answerLesson(ana, await firstLesson(ana), [false, false, true, true]);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM srs_observations').get() as any).c, 0); // 1º contato
    day(1);
    const [q1, q2] = st.questions;
    await ana.post('/api/review/answers', { questionId: q1.id, position: rightPos(q1.id) });
    await ana.post('/api/review/answers', { questionId: q2.id, position: rightPos(q2.id), confidence: 'chute' });
    const obs = srv.db.prepare('SELECT question_id, elapsed_days, stability_before, retrievability, is_correct FROM srs_observations').all().map((r: any) => ({ ...r }));
    assert.equal(obs.length, 1); // o acerto "chutado" não é evidência de lembrança
    assert.equal(obs[0].question_id, q1.id);
    assert.equal(obs[0].elapsed_days, 1);
    assert.ok(Math.abs(obs[0].retrievability - 0.9) < 1e-9); // revisou exatamente na estabilidade
    void uid;
  });

  it('reenvio no mesmo dia é idempotente: mesmo feedback, XP uma vez', async () => {
    const { wrong } = await dueTomorrow();
    const url = '/api/review/answers';
    const first = await ana.post(url, { questionId: wrong.id, position: rightPos(wrong.id) });
    const xp = (await ana.get('/api/me/xp')).body.xp.totalXp;
    const retry = await ana.post(url, { questionId: wrong.id, position: wrongPos(wrong.id) }); // tentando trocar
    assert.equal(retry.status, 200);
    assert.deepEqual([retry.body.alreadyAnswered, retry.body.correct, retry.body.box, retry.body.xpEarned], [true, true, first.body.box, 5]);
    assert.equal((await ana.get('/api/me/xp')).body.xp.totalXp, xp);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM answer_reviews').get() as any).c, 1);
  });

  it('recusa questão que ainda não venceu (409) e que não está na revisão (404)', async () => {
    const { right } = await dueTomorrow(); // venceu só em 29/11
    const r = await ana.post('/api/review/answers', { questionId: right.id, position: 0 });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'not_due');
    const outsider = (srv.db.prepare('SELECT id FROM questions ORDER BY id DESC LIMIT 1').get() as any).id;
    assert.equal((await ana.post('/api/review/answers', { questionId: outsider, position: 0 })).status, 404);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM answer_reviews').get() as any).c, 0);
  });

  it('valida alternativa e corpo; isola entre usuários', async () => {
    const { wrong } = await dueTomorrow();
    assert.equal((await ana.post('/api/review/answers', { questionId: wrong.id, position: 9 })).body.error.code, 'invalid_option');
    assert.equal((await ana.post('/api/review/answers', { questionId: wrong.id })).status, 400);
    assert.equal((await ana.post('/api/review/answers', { questionId: 'x', position: 0 })).status, 400);
    const bia = new Client(srv.baseUrl);
    await signup(bia, 'b@x.co');
    assert.equal((await bia.post('/api/review/answers', { questionId: wrong.id, position: 0 })).status, 404);
    assert.equal((await bia.get('/api/review')).body.dueCount, 0);
    assert.equal((await new Client(srv.baseUrl).post('/api/review/answers', { questionId: wrong.id, position: 0 })).status, 401);
  });
});

describe('personalização dos intervalos', () => {
  const seedObs = (uid: number, n: number, correct: 0 | 1) => {
    const qs = srv.db.prepare('SELECT id FROM questions ORDER BY id LIMIT ?').all(n) as { id: number }[];
    qs.forEach((q, i) => srv.db.prepare(
      'INSERT INTO srs_observations (user_id, question_id, local_date, elapsed_days, stability_before, retrievability, is_correct) VALUES (?, ?, ?, 10, 10, 0.9, ?)',
    ).run(uid, q.id, `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`, correct));
  };

  it('sem histórico suficiente: multiplicador 1 e inativo, informado ao aluno', async () => {
    await signup(ana, 'a@x.co');
    const p = (await ana.get('/api/review')).body.personalization;
    assert.deepEqual(p, { multiplier: 1, observations: 0, active: false, targetRetention: 0.9 });
  });

  it('quem esquece mais do que o previsto passa a ter intervalos mais curtos', async () => {
    const uid = await signup(ana, 'a@x.co');
    seedObs(uid, 30, 0); // 30 reencontros, todos errados
    const p = (await ana.get('/api/review')).body.personalization;
    assert.deepEqual([p.active, p.observations], [true, 30]);
    assert.ok(p.multiplier < 1);
    const st = await answerLesson(ana, await firstLesson(ana), [true]);
    assert.ok(item(uid, st.questions[0].id).interval_days < 3, 'acerto novo (3 dias) deveria encurtar');
  });

  it('quem lembra mais do que o previsto passa a ter intervalos mais longos', async () => {
    const uid = await signup(ana, 'a@x.co');
    seedObs(uid, 30, 1);
    const m = (await ana.get('/api/review')).body.personalization.multiplier;
    assert.ok(m > 1);
    const st = await answerLesson(ana, await firstLesson(ana), [true]);
    const days = item(uid, st.questions[0].id).interval_days;
    assert.equal(days, Math.round(3 * m)); // usa exatamente o multiplicador informado ao aluno
    assert.ok(days >= 3);
  });

  it('é individual: o histórico de um aluno não muda a agenda de outro', async () => {
    const uid = await signup(ana, 'a@x.co');
    seedObs(uid, 30, 0);
    const bia = new Client(srv.baseUrl);
    const bid = await signup(bia, 'b@x.co');
    assert.equal((await bia.get('/api/review')).body.personalization.multiplier, 1);
    const st = await answerLesson(bia, await firstLesson(bia), [true]);
    assert.equal(item(bid, st.questions[0].id).interval_days, 3);
  });
});

describe('hoje: sequência, meta diária e fuso', () => {
  it('estado inicial honesto: zeros, nada inventado', async () => {
    await signup(ana, 'a@x.co', 5);
    const t = (await ana.get('/api/today')).body;
    assert.deepEqual({ current: t.streak.current, longest: t.streak.longest, activeToday: t.streak.activeToday }, { current: 0, longest: 0, activeToday: false });
    assert.deepEqual(t.daily, { target: 6, done: 0, reached: false });
    assert.equal(t.reviewsDue, 0);
    assert.equal(t.next.lessonTitle, 'Razão e escala');
    assert.equal(t.xp.totalXp, 0);
  });

  it('meta diária conta questões respondidas (lição e revisão) e marca quando atinge', async () => {
    await signup(ana, 'a@x.co', 5); // meta: 6
    const lid = await firstLesson(ana);
    const st = await answerLesson(ana, lid, [true, false, true, false]);
    await ana.post(`/api/attempts/${st.attemptId}/finish`);
    let t = (await ana.get('/api/today')).body;
    assert.deepEqual([t.daily.done, t.daily.reached, t.streak.activeToday, t.streak.current], [4, false, true, 1]);
    await answerLesson(ana, lid, [true, true]); // mais 2 → 6
    t = (await ana.get('/api/today')).body;
    assert.deepEqual([t.daily.done, t.daily.reached], [6, true]);
  });

  it('sequência cresce, sobrevive ao dia em curso e quebra depois de um dia inteiro sem estudo', async () => {
    await signup(ana, 'a@x.co');
    const lid = await firstLesson(ana);
    const first = await answerLesson(ana, lid, [true, true, true, true]); // 26/11
    await ana.post(`/api/attempts/${first.attemptId}/finish`); // tentativa aberta seria retomada (sem resposta nova)
    day(1); await answerLesson(ana, lid, [true]); // 27/11
    let t = (await ana.get('/api/today')).body;
    assert.deepEqual({ current: t.streak.current, longest: t.streak.longest, activeToday: t.streak.activeToday }, { current: 2, longest: 2, activeToday: true });
    day(2); // 28/11, ainda não estudou: segue viva
    t = (await ana.get('/api/today')).body;
    assert.deepEqual({ current: t.streak.current, longest: t.streak.longest, activeToday: t.streak.activeToday }, { current: 2, longest: 2, activeToday: false });
    assert.deepEqual([t.daily.done, t.daily.reached], [0, false]); // a meta é por dia
    day(3); // 29/11: passou um dia inteiro
    t = (await ana.get('/api/today')).body;
    assert.deepEqual({ current: t.streak.current, longest: t.streak.longest, activeToday: t.streak.activeToday }, { current: 0, longest: 2, activeToday: false });
  });

  it('revisões vencidas aparecem em "hoje" e respondê-las conta como estudo', async () => {
    await signup(ana, 'a@x.co');
    const st = await answerLesson(ana, await firstLesson(ana), [false]);
    day(1);
    assert.equal((await ana.get('/api/today')).body.reviewsDue, 1);
    await ana.post('/api/review/answers', { questionId: st.questions[0].id, position: rightPos(st.questions[0].id) });
    const t = (await ana.get('/api/today')).body;
    assert.deepEqual([t.reviewsDue, t.daily.done, t.streak.current], [0, 1, 2]);
  });

  it('o "dia" segue o fuso do aluno (Boa Vista é UTC−4)', async () => {
    await signup(ana, 'a@x.co');
    const lid = await firstLesson(ana);
    at('2026-11-27T02:00:00Z'); // ainda 26/11, 22h em Boa Vista
    assert.equal((await ana.get('/api/today')).body.date, '2026-11-26');
    await answerLesson(ana, lid, [true]);
    assert.equal((srv.db.prepare('SELECT day FROM study_days').get() as any).day, '2026-11-26');
    at('2026-11-27T04:00:00Z'); // meia-noite local: virou
    const t = (await ana.get('/api/today')).body;
    assert.deepEqual([t.date, t.streak.current, t.streak.activeToday], ['2026-11-27', 1, false]);
  });

  it('o fuso pode ser alterado e muda o "hoje"; fuso inválido é recusado', async () => {
    await signup(ana, 'a@x.co');
    at('2026-11-27T02:00:00Z');
    assert.equal((await ana.get('/api/today')).body.date, '2026-11-26');
    const r = await ana.put('/api/me/timezone', { timezone: 'Asia/Tokyo' });
    assert.deepEqual([r.status, r.body.timezone], [200, 'Asia/Tokyo']);
    assert.equal((await ana.get('/api/today')).body.date, '2026-11-27');
    assert.equal((await ana.get('/api/auth/me')).body.user.timezone, 'Asia/Tokyo');
    for (const bad of ['Marte/Olimpo', '', 123, null]) {
      assert.equal((await ana.put('/api/me/timezone', { timezone: bad })).status, 400, String(bad));
    }
    assert.equal((await new Client(srv.baseUrl).put('/api/me/timezone', { timezone: 'UTC' })).status, 401);
  });
});

describe('persistência', () => {
  it('calendário de revisão e dias de estudo ficam gravados no banco', async () => {
    const uid = await signup(ana, 'a@x.co');
    const st = await answerLesson(ana, await firstLesson(ana), [true, false]);
    const rows = srv.db.prepare('SELECT COUNT(*) c FROM review_items WHERE user_id = ?').get(uid) as any;
    assert.equal(rows.c, 2);
    assert.equal((srv.db.prepare('SELECT answers FROM study_days WHERE user_id = ?').get(uid) as any).answers, 2);
    void st;
  });
});
