import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Client, startServer, type TestServer } from './helpers';

describe('/api/me/activity', () => {
  let s: TestServer; let c: Client; let uid: number;
  before(async () => {
    s = await startServer({}, () => new Date('2026-12-20T15:00:00Z')); // 11:00 em Manaus
    c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: 'Ana', email: 'a@t.com', password: 'senha-forte-123', timezone: 'America/Manaus' })).status, 201);
    uid = (s.db.prepare("SELECT id FROM users WHERE email = 'a@t.com'").get() as { id: number }).id;
  });
  after(async () => { await s.close(); });
  const ins = (day: string, n: number) => s.db.prepare('INSERT INTO study_days (user_id, day, answers) VALUES (?, ?, ?)').run(uid, day, n);

  it('exige login', async () => { assert.equal((await new Client(s.baseUrl).get('/api/me/activity')).status, 401); });
  it('sem estudo: 7 dias de zero, terminando hoje, e totais zerados', async () => {
    const b = (await c.get('/api/me/activity')).body;
    assert.equal(b.date, '2026-12-20'); assert.deepEqual(b.days.map((d: any) => d.date), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    assert.ok(b.days.every((d: any) => d.answers === 0)); assert.deepEqual(b.totals, { answers: 0, studyDays: 0 });
  });
  it('janela de 7 e de 30 dias, valores nos dias certos; totais contam tudo (inclusive fora da janela)', async () => {
    ins('2026-12-20', 5); ins('2026-12-18', 3); ins('2026-12-13', 4); ins('2026-11-21', 2); ins('2026-11-20', 9); // 20/11 está a 30 dias de 20/12: fora da janela de 30
    const w = (await c.get('/api/me/activity?days=7')).body;
    assert.deepEqual(w.days.map((d: any) => d.answers), [0, 0, 0, 0, 3, 0, 5]); // 14..20/12; o dia 13 já saiu
    const m = (await c.get('/api/me/activity?days=30')).body;
    assert.equal(m.days.length, 30); assert.equal(m.days[0].date, '2026-11-21'); assert.equal(m.days[0].answers, 2); assert.equal(m.days[29].answers, 5);
    assert.equal(m.days.reduce((x: number, d: any) => x + d.answers, 0), 2 + 4 + 3 + 5);
    assert.deepEqual(m.totals, { answers: 23, studyDays: 5 });
  });
  it('rejeita janela inválida e não mistura dados de outros alunos', async () => {
    for (const q of ['days=0', 'days=8', 'days=abc', 'days=-7', 'days=7;30']) assert.equal((await c.get(`/api/me/activity?${q}`)).status, 400, q);
    const o = new Client(s.baseUrl); await o.post('/api/auth/register', { name: 'Bia', email: 'b@t.com', password: 'senha-forte-123' });
    assert.deepEqual((await o.get('/api/me/activity')).body.totals, { answers: 0, studyDays: 0 });
  });
  it('o dia segue o fuso do aluno', async () => {
    assert.equal((await c.put('/api/me/timezone', { timezone: 'Asia/Tokyo' })).status, 200); // 00:00 de 21/12 em Tóquio
    assert.equal((await c.get('/api/me/activity')).body.date, '2026-12-21');
  });
});
