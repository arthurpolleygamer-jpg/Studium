import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { enroll, getActiveGoal } from '../src/server/modules/goals/service';
import { addDays, localDate } from '../src/server/lib/time';
import { Client, startServer, type TestServer } from './helpers';

let srv: TestServer;
let ana: Client;

async function signup(c: Client, email: string, timezone = 'America/Sao_Paulo') {
  const r = await c.post('/api/auth/register', { name: 'Fulano', email, password: 'senha-forte-1', timezone });
  assert.equal(r.status, 201);
  return r.body.user.id as number;
}

beforeEach(async () => {
  srv = await startServer();
  ana = new Client(srv.baseUrl);
});
afterEach(() => srv.close());

describe('GET /api/goals', () => {
  it('lista objetivos publicamente, só o ENEM disponível', async () => {
    const res = await new Client(srv.baseUrl).get('/api/goals');
    assert.equal(res.status, 200);
    const goals = res.body.goals as { slug: string; available: boolean }[];
    assert.deepEqual(goals.map((g) => [g.slug, g.available]), [
      ['enem', true],
      ['vestibulares', false],
      ['concursos', false],
    ]);
  });
});

describe('objetivo do usuário', () => {
  it('exige login', async () => {
    const c = new Client(srv.baseUrl);
    assert.equal((await c.get('/api/me/goal')).status, 401);
    assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 401);
  });

  it('começa sem objetivo', async () => {
    await signup(ana, 'a@x.co');
    const res = await ana.get('/api/me/goal');
    assert.equal(res.status, 200);
    assert.equal(res.body.goal, null);
  });

  it('matricula no ENEM e traduz o tempo diário em meta de questões', async () => {
    await signup(ana, 'a@x.co');
    const expected: Record<number, number> = { 5: 6, 10: 12, 20: 24 };
    for (const minutes of [5, 10, 20]) {
      const res = await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: minutes });
      assert.equal(res.status, 200);
      assert.equal(res.body.goal.goal.slug, 'enem');
      assert.equal(res.body.goal.dailyMinutes, minutes);
      assert.equal(res.body.goal.dailyQuestionTarget, expected[minutes]);
      assert.equal(res.body.goal.examDate, null);
      assert.equal(res.body.goal.daysUntilExam, null);
    }
  });

  it('persiste a escolha e mantém uma única matrícula ativa ao reconfigurar', async () => {
    const id = await signup(ana, 'a@x.co');
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 20 });
    const got = await ana.get('/api/me/goal');
    assert.equal(got.body.goal.dailyMinutes, 20);
    const rows = srv.db.prepare('SELECT active, daily_minutes FROM user_goals WHERE user_id = ?').all(id);
    assert.equal(rows.length, 1);
  });

  it('calcula dias até a prova no fuso do usuário', async () => {
    await signup(ana, 'a@x.co', 'America/Boa_Vista');
    const today = localDate(new Date(), 'America/Boa_Vista');
    const res = await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10, examDate: addDays(today, 10) });
    assert.equal(res.status, 200);
    assert.equal(res.body.goal.daysUntilExam, 10);
    const sameDay = await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10, examDate: today });
    assert.equal(sameDay.body.goal.daysUntilExam, 0);
  });

  it('aceita remover a data da prova (null)', async () => {
    await signup(ana, 'a@x.co');
    const today = localDate(new Date(), 'America/Sao_Paulo');
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10, examDate: addDays(today, 30) });
    const res = await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10, examDate: null });
    assert.equal(res.body.goal.examDate, null);
  });

  it('valida tempo diário, data e objetivo', async () => {
    await signup(ana, 'a@x.co');
    const today = localDate(new Date(), 'America/Sao_Paulo');
    const put = (body: unknown) => ana.put('/api/me/goal', body);

    assert.equal((await put({ goalSlug: 'enem', dailyMinutes: 7 })).status, 400);
    assert.equal((await put({ goalSlug: 'enem', dailyMinutes: '10' })).status, 400);
    assert.equal((await put({ dailyMinutes: 10 })).status, 400);
    assert.equal((await put({ goalSlug: 'enem', dailyMinutes: 10, examDate: '2026-02-30' })).status, 400);
    assert.equal((await put({ goalSlug: 'enem', dailyMinutes: 10, examDate: 'amanhã' })).status, 400);

    const past = await put({ goalSlug: 'enem', dailyMinutes: 10, examDate: addDays(today, -1) });
    assert.equal(past.status, 400);
    assert.equal(past.body.error.code, 'exam_date_past');

    const far = await put({ goalSlug: 'enem', dailyMinutes: 10, examDate: addDays(today, 4 * 365) });
    assert.equal(far.status, 400);
    assert.equal(far.body.error.code, 'exam_date_too_far');

    const missing = await put({ goalSlug: 'nao-existe', dailyMinutes: 10 });
    assert.equal(missing.status, 404);

    const soon = await put({ goalSlug: 'concursos', dailyMinutes: 10 });
    assert.equal(soon.status, 409);
    assert.equal(soon.body.error.code, 'goal_unavailable');

    // nada disso pode ter criado matrícula
    assert.equal((await ana.get('/api/me/goal')).body.goal, null);
  });

  it('isola usuários: a matrícula de um não aparece para outro', async () => {
    await signup(ana, 'a@x.co');
    const bia = new Client(srv.baseUrl);
    await signup(bia, 'b@x.co');
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 20 });
    assert.equal((await bia.get('/api/me/goal')).body.goal, null);
  });

  it('trocar de objetivo desativa o anterior, e o banco impede duas matrículas ativas', async () => {
    const id = await signup(ana, 'a@x.co');
    // O ENEM é o único disponível; cria um segundo objetivo só para exercitar a regra.
    srv.db.prepare("INSERT INTO goals (slug, name, description, available, position) VALUES ('teste', 'Teste', 'x', 1, 9)").run();
    const second = (srv.db.prepare("SELECT id FROM goals WHERE slug = 'teste'").get() as { id: number }).id;
    const enemId = (srv.db.prepare("SELECT id FROM goals WHERE slug = 'enem'").get() as { id: number }).id;

    enroll(srv.db, id, enemId, 10, null);
    enroll(srv.db, id, second, 5, null);
    assert.equal(getActiveGoal(srv.db, id, 'UTC')?.goal.slug, 'teste');
    const active = srv.db.prepare('SELECT COUNT(*) c FROM user_goals WHERE user_id = ? AND active = 1').get(id) as { c: number };
    assert.equal(active.c, 1);

    // Voltar ao ENEM reaproveita a linha antiga (preserva a história) e desativa a outra.
    enroll(srv.db, id, enemId, 20, null);
    assert.equal(getActiveGoal(srv.db, id, 'UTC')?.goal.slug, 'enem');
    assert.equal((srv.db.prepare('SELECT COUNT(*) c FROM user_goals WHERE user_id = ?').get(id) as { c: number }).c, 2);

    // Defesa em profundidade: mesmo contornando o serviço, o índice parcial recusa duas ativas.
    assert.throws(() => srv.db.prepare('UPDATE user_goals SET active = 1 WHERE user_id = ?').run(id));
  });
});

describe('GET /api/catalog', () => {
  it('exige login e objetivo escolhido', async () => {
    assert.equal((await new Client(srv.baseUrl).get('/api/catalog')).status, 401);
    await signup(ana, 'a@x.co');
    const res = await ana.get('/api/catalog');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'no_goal');
  });

  it('devolve disciplinas, tópicos e lições em ordem, com pré-requisitos', async () => {
    await signup(ana, 'a@x.co');
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    const res = await ana.get('/api/catalog');
    assert.equal(res.status, 200);
    assert.equal(res.body.goal.slug, 'enem');

    const subjects = res.body.subjects as any[];
    assert.deepEqual(subjects.map((s) => s.slug), ['matematica', 'portugues']);
    const mat = subjects[0];
    assert.deepEqual(mat.topics.map((t: any) => [t.slug, t.prerequisites[0]?.slug ?? null]), [
      ['razao-proporcao', null],
      ['porcentagem', 'razao-proporcao'],
      ['funcoes-1-grau', 'porcentagem'],
    ]);
    for (const t of mat.topics) {
      assert.equal(t.lessons.length, 2);
      for (const l of t.lessons) {
        assert.equal(l.questionCount, 4);
        assert.equal(l.xpReward, 20);
      }
    }
    assert.deepEqual(
      subjects[1].topics.map((t: any) => t.slug),
      ['interpretacao-texto', 'funcoes-linguagem'],
    );
  });

  it('NÃO vaza gabarito, explicações nem enunciados no catálogo', async () => {
    await signup(ana, 'a@x.co');
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    const res = await ana.get('/api/catalog');
    const raw = JSON.stringify(res.body);
    for (const forbidden of ['correct', 'explanation', 'is_correct', 'prompt', 'options', 'mat.razao.escala.q1']) {
      assert.ok(!raw.includes(forbidden), `catálogo expõe "${forbidden}"`);
    }
  });
});
