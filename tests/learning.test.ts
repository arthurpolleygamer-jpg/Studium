import assert from 'node:assert/strict';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { awardXp, totalXp } from '../src/server/modules/xp/service';
import { Client, startServer, tempDir, type TestServer } from './helpers';

let srv: TestServer;
let ana: Client;

async function signupAndEnroll(c: Client, email: string): Promise<number> {
  const r = await c.post('/api/auth/register', { name: 'Aluno', email, password: 'senha-forte-1' });
  assert.equal(r.status, 201);
  const e = await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
  assert.equal(e.status, 200);
  return r.body.user.id as number;
}

const correctPosition = (qid: number) =>
  (srv.db.prepare('SELECT position FROM question_options WHERE question_id = ? AND is_correct = 1').get(qid) as { position: number }).position;
const wrongPosition = (qid: number) =>
  (srv.db.prepare('SELECT position FROM question_options WHERE question_id = ? AND is_correct = 0 ORDER BY position').get(qid) as { position: number }).position;

async function trail(c: Client) {
  const r = await c.get('/api/trail');
  assert.equal(r.status, 200);
  return r.body;
}
const lessonIdByTitle = (t: any, title: string): number =>
  t.subjects.flatMap((s: any) => s.topics.flatMap((x: any) => x.lessons)).find((l: any) => l.title === title).id;

/** Percorre uma lição acertando `rightCount` questões (as primeiras) e errando o resto. */
async function playLesson(c: Client, lessonId: number, rightCount: number) {
  const start = await c.post(`/api/lessons/${lessonId}/attempts`);
  assert.equal(start.status, 200);
  const answers: any[] = [];
  for (const [i, q] of (start.body.questions as any[]).entries()) {
    const pos = i < rightCount ? correctPosition(q.id) : wrongPosition(q.id);
    const a = await c.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q.id, position: pos });
    assert.equal(a.status, 200);
    answers.push(a.body);
  }
  const finish = await c.post(`/api/attempts/${start.body.attemptId}/finish`);
  assert.equal(finish.status, 200);
  return { start: start.body, answers, result: finish.body };
}

beforeEach(async () => {
  srv = await startServer();
  ana = new Client(srv.baseUrl);
});
afterEach(() => srv.close());

describe('trilha', () => {
  it('exige login e objetivo', async () => {
    assert.equal((await new Client(srv.baseUrl).get('/api/trail')).status, 401);
    await ana.post('/api/auth/register', { name: 'A', email: 'a@x.co', password: 'senha-forte-1' });
    const r = await ana.get('/api/trail');
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'no_goal');
  });

  it('estado inicial: só a primeira lição liberada, XP zerado', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const t = await trail(ana);
    const mat = t.subjects[0];
    assert.deepEqual(mat.topics.map((x: any) => x.status), ['available', 'locked', 'locked']);
    assert.deepEqual(mat.topics[0].lessons.map((l: any) => l.status), ['available', 'locked']);
    assert.deepEqual(t.subjects[1].topics.map((x: any) => x.status), ['available', 'locked']);
    assert.equal(t.next.lessonTitle, 'Razão e escala');
    assert.equal(t.next.resuming, false);
    assert.deepEqual([t.xp.totalXp, t.xp.level, t.xp.rank], [0, 1, 'Aspirante']);
  });
});

describe('iniciar tentativa', () => {
  it('entrega as questões SEM gabarito nem explicação', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const r = await ana.post(`/api/lessons/${lid}/attempts`);
    assert.equal(r.status, 200);
    assert.equal(r.body.questions.length, 4);
    assert.equal(r.body.passPercent, 70);
    assert.deepEqual(r.body.answered, []);
    for (const q of r.body.questions) assert.equal(q.options.length, 4);
    const raw = JSON.stringify(r.body);
    for (const forbidden of ['correct', 'explanation', 'is_correct', 'Autoral']) {
      assert.ok(!raw.includes(forbidden), `a tentativa expõe "${forbidden}"`);
    }
  });

  it('recusa lição bloqueada (409) e lição inexistente ou id inválido (404)', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const t = await trail(ana);
    const locked = lessonIdByTitle(t, 'Regra de três');
    const r = await ana.post(`/api/lessons/${locked}/attempts`);
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'lesson_locked');
    const otherTopic = lessonIdByTitle(t, 'Calculando porcentagens');
    assert.equal((await ana.post(`/api/lessons/${otherTopic}/attempts`)).status, 409);
    assert.equal((await ana.post('/api/lessons/99999/attempts')).status, 404);
    assert.equal((await ana.post('/api/lessons/abc/attempts')).status, 404);
    assert.equal((await ana.post('/api/lessons/0/attempts')).status, 404);
    assert.equal((await ana.post('/api/lessons/-1/attempts')).status, 404);
    // nenhuma tentativa pode ter sido criada
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM attempts').get() as { c: number }).c, 0);
  });

  it('exige login', async () => {
    assert.equal((await new Client(srv.baseUrl).post('/api/lessons/1/attempts')).status, 401);
  });

  it('retoma a tentativa aberta, devolvendo as respostas já dadas', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const first = await ana.post(`/api/lessons/${lid}/attempts`);
    const q = first.body.questions[0];
    await ana.post(`/api/attempts/${first.body.attemptId}/answers`, { questionId: q.id, position: correctPosition(q.id) });

    const again = await ana.post(`/api/lessons/${lid}/attempts`);
    assert.equal(again.body.attemptId, first.body.attemptId);
    assert.equal(again.body.answered.length, 1);
    assert.equal(again.body.answered[0].questionId, q.id);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM attempts').get() as { c: number }).c, 1);
    assert.equal((await trail(ana)).next.resuming, true);
  });
});

describe('responder', () => {
  async function open() {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const start = (await ana.post(`/api/lessons/${lid}/attempts`)).body;
    return { start, q: start.questions[0] };
  }

  it('acerto: corrige no servidor, mostra a explicação e dá 10 XP', async () => {
    const { start, q } = await open();
    const pos = correctPosition(q.id);
    const r = await ana.post(`/api/attempts/${start.attemptId}/answers`, { questionId: q.id, position: pos });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.correct, r.body.correctPosition, r.body.xpEarned, r.body.alreadyAnswered], [true, pos, 10, false]);
    assert.ok(r.body.explanation.length > 10);
    assert.equal((await ana.get('/api/me/xp')).body.xp.totalXp, 10);
  });

  it('erro: indica o gabarito, não dá XP', async () => {
    const { start, q } = await open();
    const wrong = wrongPosition(q.id);
    const r = await ana.post(`/api/attempts/${start.attemptId}/answers`, { questionId: q.id, position: wrong });
    assert.deepEqual([r.body.correct, r.body.xpEarned], [false, 0]);
    assert.equal(r.body.correctPosition, correctPosition(q.id));
    assert.notEqual(r.body.correctPosition, wrong);
    assert.equal((await ana.get('/api/me/xp')).body.xp.totalXp, 0);
  });

  it('reenvio é idempotente: não duplica XP e não permite trocar a resposta', async () => {
    const { start, q } = await open();
    const right = correctPosition(q.id);
    const url = `/api/attempts/${start.attemptId}/answers`;
    await ana.post(url, { questionId: q.id, position: right });
    const retry = await ana.post(url, { questionId: q.id, position: right });
    assert.equal(retry.body.alreadyAnswered, true);
    assert.equal(retry.body.xpEarned, 10); // o que já havia sido ganho
    assert.equal(totalXp(srv.db, 1), 10); // mas o total não dobrou
    // tentar "corrigir" a resposta depois de ver o feedback: vale a original
    const cheat = await ana.post(url, { questionId: q.id, position: wrongPosition(q.id) });
    assert.equal(cheat.body.correct, true);
    assert.equal(cheat.body.selectedPosition, right);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM answers').get() as { c: number }).c, 1);
  });

  it('valida alternativa, questão e corpo', async () => {
    const { start, q } = await open();
    const url = `/api/attempts/${start.attemptId}/answers`;
    const bad = await ana.post(url, { questionId: q.id, position: 7 });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'invalid_option');
    const foreign = (srv.db.prepare("SELECT id FROM questions WHERE key = 'mat.razao.regra3.q1'").get() as { id: number }).id;
    const wrongLesson = await ana.post(url, { questionId: foreign, position: 0 });
    assert.equal(wrongLesson.status, 400);
    assert.equal(wrongLesson.body.error.code, 'question_not_in_lesson');
    assert.equal((await ana.post(url, { questionId: q.id })).status, 400);
    assert.equal((await ana.post(url, { questionId: 'x', position: 0 })).status, 400);
    assert.equal((await ana.post(url, { questionId: q.id, position: 1.5 })).status, 400);
    assert.equal((await ana.post(url, { questionId: q.id, position: -1 })).status, 400);
    assert.equal((await ana.post('/api/attempts/abc/answers', { questionId: q.id, position: 0 })).status, 404);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM answers').get() as { c: number }).c, 0);
  });

  it('isolamento: não é possível responder nem finalizar a tentativa de outro usuário', async () => {
    const { start, q } = await open();
    const bia = new Client(srv.baseUrl);
    await signupAndEnroll(bia, 'b@x.co');
    const a = await bia.post(`/api/attempts/${start.attemptId}/answers`, { questionId: q.id, position: correctPosition(q.id) });
    assert.equal(a.status, 404);
    assert.equal((await bia.post(`/api/attempts/${start.attemptId}/finish`)).status, 404);
    assert.equal((await new Client(srv.baseUrl).post(`/api/attempts/${start.attemptId}/finish`)).status, 401);
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM answers').get() as { c: number }).c, 0);
  });
});

describe('finalizar', () => {
  it('recusa finalizar com questões em aberto', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const start = (await ana.post(`/api/lessons/${lid}/attempts`)).body;
    const q = start.questions[0];
    await ana.post(`/api/attempts/${start.attemptId}/answers`, { questionId: q.id, position: 0 });
    const r = await ana.post(`/api/attempts/${start.attemptId}/finish`);
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'attempt_incomplete');
    assert.equal(r.body.error.details[0].message, '1 de 4');
  });

  it('aprovação: 4/4 rende 40 XP das questões + 20 do bônus e libera a lição seguinte', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const { result } = await playLesson(ana, lid, 4);
    assert.deepEqual(
      [result.correct, result.total, result.percent, result.passed],
      [4, 4, 100, true],
    );
    assert.deepEqual(result.xp, { answers: 40, lessonBonus: 20, total: 60 });
    assert.equal(result.summary.totalXp, 60);
    assert.equal(result.leveledUp, false);
    assert.deepEqual(result.mistakeQuestionIds, []);
    assert.deepEqual(result.starsLit, []);
    assert.equal(result.next.lessonTitle, 'Regra de três');

    const t = await trail(ana);
    assert.deepEqual(t.subjects[0].topics[0].lessons.map((l: any) => [l.status, l.bestPercent]), [['completed', 100], ['available', null]]);
  });

  it('3/4 (75%) aprova; 2/4 (50%) reprova', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const fail = (await playLesson(ana, lid, 2)).result;
    assert.deepEqual([fail.passed, fail.percent, fail.xp.lessonBonus], [false, 50, 0]);
    assert.equal(fail.mistakeQuestionIds.length, 2);
    const pass = (await playLesson(ana, lid, 3)).result;
    assert.deepEqual([pass.passed, pass.percent], [true, 75]);
  });

  it('reprovação não conclui nem libera a próxima, mas registra a melhor nota', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const t0 = await trail(ana);
    const lid = lessonIdByTitle(t0, 'Razão e escala');
    await playLesson(ana, lid, 2);
    const t = await trail(ana);
    const lessons = t.subjects[0].topics[0].lessons;
    assert.deepEqual([lessons[0].status, lessons[0].bestPercent, lessons[1].status], ['available', 50, 'locked']);
    assert.equal((await ana.post(`/api/lessons/${lessonIdByTitle(t0, 'Regra de três')}/attempts`)).status, 409);
  });

  it('anti-farming: refazer a lição só rende XP das questões nunca acertadas antes', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');

    const first = (await playLesson(ana, lid, 2)).result; // acerta 2 de 4
    assert.equal(first.xp.total, 20);

    const second = (await playLesson(ana, lid, 4)).result; // agora acerta tudo
    // As 2 que já tinham rendido não rendem de novo; as outras 2 rendem 20; passa: +20 de bônus.
    assert.deepEqual(second.xp, { answers: 20, lessonBonus: 20, total: 40 });
    assert.equal(second.summary.totalXp, 60); // = 4 × 10 + 20, o máximo possível da lição

    const third = (await playLesson(ana, lid, 4)).result; // repetição: zero
    assert.deepEqual(third.xp, { answers: 0, lessonBonus: 0, total: 0 });
    assert.equal(third.summary.totalXp, 60);
    assert.equal(totalXp(srv.db, 1), 60);
  });

  it('refazer não rebaixa o progresso (melhor nota e conclusão são preservadas)', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    await playLesson(ana, lid, 4);
    await playLesson(ana, lid, 0); // volta e vai mal de propósito
    const row = srv.db.prepare('SELECT best_percent, attempts, completed_at FROM user_lesson_progress').get() as any;
    assert.equal(row.best_percent, 100);
    assert.equal(row.attempts, 2);
    assert.ok(row.completed_at);
    const l = (await trail(ana)).subjects[0].topics[0].lessons[0];
    assert.deepEqual([l.status, l.bestPercent], ['completed', 100]);
  });

  it('finalizar duas vezes devolve o mesmo resultado e não duplica XP', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const { start, result } = await playLesson(ana, lid, 4);
    const again = await ana.post(`/api/attempts/${start.attemptId}/finish`);
    assert.equal(again.status, 200);
    assert.deepEqual(again.body.xp, result.xp);
    assert.equal(again.body.summary.totalXp, 60);
    assert.equal(totalXp(srv.db, 1), 60);
    assert.deepEqual(again.body.starsLit, []); // eventos não se repetem
    assert.equal((srv.db.prepare('SELECT attempts FROM user_lesson_progress').get() as any).attempts, 1);
  });

  it('não aceita respostas depois de finalizada', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const lid = lessonIdByTitle(await trail(ana), 'Razão e escala');
    const { start } = await playLesson(ana, lid, 4);
    const q = start.questions[0];
    const r = await ana.post(`/api/attempts/${start.attemptId}/answers`, { questionId: q.id, position: 0 });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'attempt_finished');
  });
});

describe('dominar um tópico', () => {
  it('acende a estrela, libera o próximo tópico e sobe de nível', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const t0 = await trail(ana);
    const l1 = (await playLesson(ana, lessonIdByTitle(t0, 'Razão e escala'), 4)).result;
    assert.equal(l1.starsLit.length, 0);
    assert.equal(l1.leveledUp, false); // 60 XP: ainda nível 1

    const l2 = (await playLesson(ana, lessonIdByTitle(t0, 'Regra de três'), 4)).result;
    assert.deepEqual(l2.starsLit, [{ slug: 'razao-proporcao', name: 'Razão e proporção' }]);
    assert.deepEqual(l2.unlocked, [{ slug: 'porcentagem', name: 'Porcentagem' }]);
    assert.equal(l2.summary.totalXp, 120); // 8 questões × 10 + 2 bônus × 20
    assert.equal(l2.summary.level, 2);
    assert.equal(l2.leveledUp, true);
    assert.equal(l2.next.topicName, 'Porcentagem');

    const t = await trail(ana);
    assert.deepEqual(t.subjects[0].topics.map((x: any) => x.status), ['mastered', 'available', 'locked']);
    // e agora a primeira lição de Porcentagem abre
    assert.equal((await ana.post(`/api/lessons/${lessonIdByTitle(t0, 'Calculando porcentagens')}/attempts`)).status, 200);
    // mas a segunda ainda não
    assert.equal((await ana.post(`/api/lessons/${lessonIdByTitle(t0, 'Aumentos e descontos')}/attempts`)).status, 409);
  });

  it('as disciplinas avançam de forma independente', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const t0 = await trail(ana);
    await playLesson(ana, lessonIdByTitle(t0, 'Ideia central e argumentação'), 4);
    const t = await trail(ana);
    assert.deepEqual(t.subjects[0].topics.map((x: any) => x.status), ['available', 'locked', 'locked']); // Matemática intacta
    assert.equal(t.subjects[1].topics[0].status, 'in_progress');
  });
});

describe('isolamento e persistência', () => {
  it('o progresso e o XP de um usuário não afetam outro', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    const bia = new Client(srv.baseUrl);
    await signupAndEnroll(bia, 'b@x.co');
    await playLesson(ana, lessonIdByTitle(await trail(ana), 'Razão e escala'), 4);
    const tb = await trail(bia);
    assert.equal(tb.xp.totalXp, 0);
    assert.equal(tb.subjects[0].topics[0].lessons[0].status, 'available');
    assert.equal(tb.subjects[0].topics[0].lessons[0].bestPercent, null);
  });

  it('o progresso sobrevive ao reinício do servidor (banco em arquivo)', async () => {
    await srv.close();
    const file = path.join(tempDir(), 'persist.db');
    srv = await startServer({ dbPath: file });
    ana = new Client(srv.baseUrl);
    await signupAndEnroll(ana, 'a@x.co');
    await playLesson(ana, lessonIdByTitle(await trail(ana), 'Razão e escala'), 4);
    await srv.close();

    srv = await startServer({ dbPath: file });
    const again = new Client(srv.baseUrl);
    const login = await again.post('/api/auth/login', { email: 'a@x.co', password: 'senha-forte-1' });
    assert.equal(login.status, 200);
    const t = await trail(again);
    assert.equal(t.xp.totalXp, 60);
    assert.equal(t.subjects[0].topics[0].lessons[0].status, 'completed');
    assert.equal(t.next.lessonTitle, 'Regra de três');
  });
});

describe('XP: garantias do banco', () => {
  it('o mesmo (usuário, tipo, referência) só rende uma vez, mesmo chamando direto', async () => {
    await signupAndEnroll(ana, 'a@x.co');
    assert.equal(awardXp(srv.db, 1, 'question_first_correct', 5, 10), 10);
    assert.equal(awardXp(srv.db, 1, 'question_first_correct', 5, 10), 0);
    assert.equal(awardXp(srv.db, 1, 'lesson_first_pass', 5, 20), 20); // outro tipo, mesma referência: ok
    assert.equal(totalXp(srv.db, 1), 30);
    assert.equal(awardXp(srv.db, 1, 'lesson_first_pass', 6, 0), 0); // valor nulo não grava
    assert.throws(() => srv.db.prepare("INSERT INTO xp_events (user_id, kind, ref_id, amount) VALUES (1, 'x', 1, -5)").run());
  });
});
