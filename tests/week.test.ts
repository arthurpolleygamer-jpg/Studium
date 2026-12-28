import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { weekOf } from '../src/server/modules/study/streak';
import { Client, startServer } from './helpers';

const flags = (w: ReturnType<typeof weekOf>) => w.map((d) => (d.studied ? 'X' : '.')).join('');

describe('semana (segunda a domingo)', () => {
  it('domingo 20/12/2026: a semana vai de 14 a 20; marca os dias estudados e o de hoje', () => {
    const w = weekOf(['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-20', '2026-12-13'], '2026-12-20');
    assert.deepEqual(w.map((d) => d.date), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    assert.equal(flags(w), 'XX.X..X'); // 13/12 (domingo anterior) fica fora
    assert.deepEqual(w.map((d) => d.isToday), [false, false, false, false, false, false, true]);
    assert.ok(w.every((d) => !d.future));
  });
  it('segunda-feira 21/12: só hoje existe; os outros dias são futuros e nunca contam como estudados', () => {
    const w = weekOf(['2026-12-20', '2026-12-22', '2026-12-27'], '2026-12-21'); // datas futuras (troca de fuso) são ignoradas
    assert.equal(w[0]!.date, '2026-12-21'); assert.equal(w[6]!.date, '2026-12-27');
    assert.equal(flags(w), '.......');
    assert.deepEqual(w.map((d) => d.future), [false, true, true, true, true, true, true]);
    assert.equal(w[0]!.isToday, true);
  });
  it('quarta-feira no meio da semana e virada de ano (31/12/2026 é quinta)', () => {
    assert.equal(weekOf([], '2026-12-16')[0]!.date, '2026-12-14');
    const w = weekOf(['2026-12-28', '2027-01-01'], '2026-12-31');
    assert.deepEqual([w[0]!.date, w[6]!.date], ['2026-12-28', '2027-01-03']);
    assert.equal(flags(w), 'X......'); // 01/01 é futuro
  });
});

describe('/api/today devolve a semana', () => {
  it('reflete study_days do aluno no fuso dele', async () => {
    const s = await startServer({}, () => new Date('2026-12-20T15:00:00Z'));
    try {
      const c = new Client(s.baseUrl);
      assert.equal((await c.post('/api/auth/register', { name: 'A', email: 'a@t.com', password: 'senha-forte-1', timezone: 'America/Manaus' })).status, 201);
      assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
      const uid = (s.db.prepare("SELECT id FROM users WHERE email='a@t.com'").get() as { id: number }).id;
      for (const d of ['2026-12-14', '2026-12-15', '2026-12-18']) s.db.prepare('INSERT INTO study_days (user_id, day, answers) VALUES (?, ?, 3)').run(uid, d);
      const t = (await c.get('/api/today')).body;
      assert.equal(flags(t.week), 'XX..X..'); assert.equal(t.week[6].isToday, true); assert.equal(t.week[6].date, '2026-12-20');
    } finally { await s.close(); }
  });
});
