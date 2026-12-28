import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { MIN_COHORT, addDays, getAnalytics } from '../src/server/modules/analytics/metrics';
import { startServer, type TestServer, insertAnswer } from './helpers';

const NOW = new Date('2026-12-20T15:00:00Z');
let s: TestServer; let seq = 0; let qid: number; let tid: number;
beforeEach(async () => {
  s = await startServer({}, () => NOW); seq = 0;
  const q = s.db.prepare('SELECT q.id, l.topic_id t FROM questions q JOIN lessons l ON l.id=q.lesson_id LIMIT 1').get() as any; qid = q.id; tid = q.t;
});
afterEach(() => s.close());

function user(role: string, created: string): number {
  seq++;
  return Number(s.db.prepare("INSERT INTO users (email, name, password_hash, role, created_at) VALUES (?, ?, 'x', ?, ?)").run(`u${seq}@t.com`, `U${seq}`, role, `${created}T12:00:00.000Z`).lastInsertRowid);
}
const answer = (uid: number, day: string) => insertAnswer(s.db, { userId: uid, questionId: qid, correct: true, day });
const v = (m: any) => { assert.equal(m.status, 'ok', JSON.stringify(m)); return m.value; };

describe('analytics: definições e valores', () => {
  it('sem nenhuma atividade: "sem dados", nunca zero', () => {
    const a = getAnalytics(s.db, NOW);
    for (const m of [a.dau, a.wau, a.mau]) assert.deepEqual(m, { status: 'no_data', reason: 'no_students_activity' });
    assert.equal(a.dailyActive, null);
    for (const m of [a.stickiness, a.activation7, a.retention.d1, a.retention.d7, a.retention.d30, a.churn14]) assert.deepEqual(m, { status: 'no_data', reason: 'no_eligible_students' });
  });

  it('cenário calculado à mão: DAU/WAU/MAU, retenção, abandono, ativação; equipe e imaturos fora', () => {
    const us: number[] = [];
    for (let i = 0; i < 12; i++) us.push(user('student', '2026-11-29'));
    const plays = (ids: number[], ds: string[]) => ids.forEach((u) => ds.forEach((d) => answer(u, d)));
    plays(us.slice(0, 3), ['2026-12-01', '2026-12-02', '2026-12-08', '2026-12-20']);
    plays(us.slice(3, 6), ['2026-12-01', '2026-12-02', '2026-12-08']);
    plays(us.slice(6, 9), ['2026-12-01', '2026-12-02']);
    plays(us.slice(9, 12), ['2026-12-01']);
    user('student', '2026-11-29');                 // cadastrado há tempo, nunca respondeu
    user('student', '2026-12-19');                 // cadastro imaturo (< 7 dias)
    const staff = user('editor', '2026-11-01'); answer(staff, '2026-12-20'); answer(staff, '2026-12-19'); // equipe não conta
    s.db.prepare("UPDATE users SET role='teacher' WHERE id=?").run(staff);
    const a = getAnalytics(s.db, NOW);
    assert.equal(a.asOf, '2026-12-20'); assert.equal(a.students, 14);
    assert.equal(v(a.dau), 3); assert.equal(v(a.wau), 3); assert.equal(v(a.mau), 12);
    assert.deepEqual(v(a.stickiness), { rate: 25, cohort: 12 });
    assert.deepEqual(v(a.retention.d1), { rate: 75, cohort: 12 });
    assert.deepEqual(v(a.retention.d7), { rate: 50, cohort: 12 });
    assert.deepEqual(a.retention.d30, { status: 'no_data', reason: 'no_eligible_students' }, 'janela de 30 dias ainda não fechou para ninguém');
    assert.deepEqual(v(a.churn14), { rate: 50, cohort: 12 });
    assert.deepEqual(v(a.activation7), { rate: 92.3, cohort: 13 });
    assert.equal(a.dailyActive!.length, 30);
    assert.deepEqual([a.dailyActive![0], a.dailyActive![29]], [{ day: '2026-11-21', users: 0 }, { day: '2026-12-20', users: 3 }]);
    assert.equal(a.dailyActive!.find((d) => d.day === '2026-12-01')!.users, 12);
  });

  it('coorte mínima: 9 → sem dados; 10 → aparece (fronteira)', () => {
    for (let i = 0; i < MIN_COHORT - 1; i++) answer(user('student', '2026-11-01'), '2026-11-02');
    assert.deepEqual(getAnalytics(s.db, NOW).retention.d1, { status: 'no_data', reason: 'insufficient_cohort' });
    assert.equal(getAnalytics(s.db, NOW).churn14.status, 'no_data');
    answer(user('student', '2026-11-01'), '2026-11-02');
    const a = getAnalytics(s.db, NOW);
    assert.deepEqual(v(a.retention.d1), { rate: 0, cohort: 10 });
    assert.deepEqual(v(a.churn14), { rate: 100, cohort: 10 });
  });

  it('janelas: fronteiras de WAU/MAU e de 14 dias', () => {
    const ids: number[] = [];
    for (let i = 0; i < 10; i++) { const u = user('student', '2026-10-01'); ids.push(u); answer(u, '2026-10-05'); answer(u, i < 4 ? '2026-12-07' : '2026-12-06'); }
    // última resposta em 12-07 = dentro dos 14 dias (12-07..12-20); em 12-06 = fora
    let a = getAnalytics(s.db, NOW);
    assert.deepEqual(v(a.churn14), { rate: 60, cohort: 10 });
    assert.equal(v(a.dau), 0); assert.equal(v(a.wau), 0); assert.equal(v(a.mau), 10, '12-06 e 12-07 estão a menos de 30 dias');
    answer(ids[0]!, '2026-12-14'); // 6 dias atrás: dentro da semana
    answer(ids[1]!, '2026-12-13'); // 7 dias atrás: fora da semana
    a = getAnalytics(s.db, NOW);
    assert.equal(v(a.wau), 1);
    // MAU: 29 dias atrás entra, 30 fora (usa estudantes novos para isolar a janela)
    const s2 = user('student', '2026-10-01'); answer(s2, '2026-11-21');
    const s3 = user('student', '2026-10-01'); answer(s3, '2026-11-20');
    assert.equal(v(getAnalytics(s.db, NOW).mau), 11);
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  });
  it('ativação: responder no 7º dia conta, no 8º não', () => {
    for (let i = 0; i < 10; i++) answer(user('student', '2026-11-01'), i < 5 ? '2026-11-08' : '2026-11-09');
    assert.deepEqual(v(getAnalytics(s.db, NOW).activation7), { rate: 50, cohort: 10 });
  });

  it('respostas repetidas do mesmo evento não inflam (idempotência por UNIQUE)', () => {
    const u = user('student', '2026-11-01'); const id = answer(u, '2026-12-20');
    const { id: _i, ...row } = s.db.prepare('SELECT * FROM answers WHERE id = ?').get(id) as any; const cols = Object.keys(row);
    assert.throws(() => s.db.prepare(`INSERT INTO answers (${cols.join()}) VALUES (${cols.map(() => '?').join()})`).run(...(Object.values(row) as any)), /UNIQUE/);
    assert.equal(v(getAnalytics(s.db, NOW).dau), 1);
  });
});
