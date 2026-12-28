import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseCsv } from '../src/server/lib/csv';
import { computeMastery, type MasteryEvent } from '../src/server/modules/pedagogy/mastery';
import { estimateMultiplier } from '../src/server/modules/review/schedule';
import { getPersonalization } from '../src/server/modules/review/agenda';
import { Client, startServer, type TestServer, insertAnswer } from './helpers';

const PASS = 'senha-forte-123'; let s: TestServer; let now = new Date('2026-12-20T15:00:00Z');
const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any;

/** 90% de acerto revisando com o dobro do intervalo ideal. */
const obs = (n: number) => Array.from({ length: 200 }, (_, i) => ({ elapsedDays: 6, stabilityBefore: 3, correct: i % 10 !== 0, optionCount: n }));

describe('domínio com 4 e 5 alternativas', () => {
  const ev = (q: number, correct: boolean, optionCount?: number): MasteryEvent => ({ questionId: q, correct, difficulty: 'medio', confidence: null, localDate: '2026-12-20', answeredAt: `2026-12-20T10:0${q}:00Z`, ...(optionCount ? { optionCount } : {}) });
  const run = (e: MasteryEvent[]) => computeMastery(e, { today: '2026-12-20', availableDifficulties: ['medio'], bankSize: 8, dueNow: 0, overdue: 0 });
  it('desconta 25% com 4, 20% com 5 e a média quando misturado (valores à mão)', () => {
    const half = (n?: number) => [ev(1, true, n), ev(2, true, n), ev(3, false, n), ev(4, false, n)]; // 50% de acerto
    assert.equal(run(half(4)).estimate!.correctedPoint, 0.333); // (0,50 − 0,25) / 0,75
    assert.equal(run(half()).estimate!.correctedPoint, 0.333, 'sem informação = 4');
    assert.equal(run(half(5)).estimate!.correctedPoint, 0.375); // (0,50 − 0,20) / 0,80
    const mixed = run([ev(1, true, 4), ev(2, true, 4), ev(3, false, 5), ev(4, false, 5)]); assert.equal(mixed.estimate!.correctedPoint, 0.355); // piso 0,225: 0,275 / 0,775
    assert.match(run(half(5)).reasons[0]!, /chute esperado \(20%\)/);
  });
  it('quem acerta só no chute fica em zero nos dois formatos', () => {
    assert.equal(run([ev(1, true, 4), ev(2, false, 4), ev(3, false, 4), ev(4, false, 4)]).estimate!.correctedPoint, 0);
    assert.equal(run([ev(1, true, 5), ev(2, false, 5), ev(3, false, 5), ev(4, false, 5), ev(5, false, 5)]).estimate!.correctedPoint, 0);
  });
  it('a estimativa conservadora usa o mesmo piso: 8 de 8 dá Wilson 0,7473 → 0,663 com 4 e 0,684 com 5', () => {
    const all = (n: number) => run(Array.from({ length: 8 }, (_, i) => ev(i + 1, true, n))).estimate!.conservative;
    assert.equal(all(4), 0.663); assert.equal(all(5), 0.684);
  });
  it('revisão: os mesmos acertos valem mais como memória quando chutar era mais difícil', () => {
    const four = estimateMultiplier(obs(4)); const five = estimateMultiplier(obs(5)); assert.ok(five.multiplier > four.multiplier, `${five.multiplier} x ${four.multiplier}`);
    assert.deepEqual(estimateMultiplier(obs(4).map(({ optionCount: _, ...o }) => o)), four, 'sem informação = 4');
  });
});

describe('questão com 5 alternativas, de ponta a ponta', () => {
  let ed: Client; let rev: Client; let adm: Client; let c: Client; let lesson: number; let qid: number;
  const staff = async (role: string) => { const x = new Client(s.baseUrl); await x.post('/api/auth/register', { name: role, email: `${role}@t.com`, password: PASS }); s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, `${role}@t.com`); return x; };
  const data = (options: string[], correct: number) => ({ lessonId: lesson, prompt: 'Qual letra?', explanation: 'Porque sim, pelo raciocínio.', difficulty: 'medio', source: 'autoral', options, correct });
  const publish = async (d: object, entityId: number | null = null) => { const r = (await ed.post('/api/admin/revisions', { entityType: 'question', entityId, data: d })).body.revision.id; assert.equal((await ed.post(`/api/admin/revisions/${r}/submit`)).status, 200); assert.equal((await rev.post(`/api/admin/revisions/${r}/approve`)).status, 200); assert.equal((await adm.post(`/api/admin/revisions/${r}/publish`)).status, 200); return one('SELECT entity_id e FROM cms_revisions WHERE id = ?', r).e as number; };
  before(async () => { s = await startServer({}, () => now); ed = await staff('editor'); rev = await staff('reviewer'); adm = await staff('admin'); c = new Client(s.baseUrl); await c.post('/api/auth/register', { name: 'A', email: 'a@t.com', password: PASS, timezone: 'America/Manaus' }); await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); lesson = (await c.get('/api/trail')).body.next.lessonId; });
  after(async () => { await s.close(); });

  it('publica, o aluno recebe 5, responde a E e a resposta guarda que eram 5; revisão no dia seguinte também', async () => {
    qid = await publish(data(['v1', 'v2', 'v3', 'v4', 'v5'], 4)); const att = (await c.post(`/api/lessons/${lesson}/attempts`)).body; const q = att.questions.find((x: any) => x.id === qid); assert.deepEqual(q.options.map((o: any) => o.label), ['v1', 'v2', 'v3', 'v4', 'v5']);
    const f = (await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: qid, position: 4 })).body; assert.equal(f.correct, true); const other = att.questions.find((x: any) => x.id !== qid); await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: other.id, position: 0 });
    const counts = Object.fromEntries((s.db.prepare('SELECT question_id q, option_count n FROM answer_events').all() as any[]).map((r) => [r.q, r.n])); assert.deepEqual(counts, { [qid]: 5, [other.id]: 4 });
    s.db.prepare("UPDATE review_items SET due_date = '2026-12-21' WHERE question_id = ?").run(qid); now = new Date('2026-12-21T15:00:00Z'); assert.equal((await c.post('/api/review/answers', { questionId: qid, position: 3 })).body.correct, false); assert.equal(one('SELECT option_count n FROM srs_observations WHERE question_id = ?', qid).n, 5);
  });
  it('editar de 5 para 4 remove a E; o passado continua com 5; quem tinha marcado a E entende o que houve', async () => {
    const b = new Client(s.baseUrl); await b.post('/api/auth/register', { name: 'B', email: 'b@t.com', password: PASS }); await b.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    await publish(data(['v1', 'v2', 'v3', 'v4', 'v5'], 0), qid); const att = (await b.post(`/api/lessons/${lesson}/attempts`)).body; for (const q of att.questions) await b.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: q.id === qid ? 4 : one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q.id).p }); await b.post(`/api/attempts/${att.attemptId}/finish`);
    await publish(data(['v1', 'v2', 'v3', 'v4'], 0), qid); assert.equal(one('SELECT COUNT(*) n FROM question_options WHERE question_id = ?', qid).n, 4); assert.equal(one('SELECT MIN(option_count) n FROM answer_events WHERE question_id = ?', qid).n, 5);
    assert.deepEqual((await b.get(`/api/attempts/${att.attemptId}/mistakes`)).body.items.map((m: any) => [m.selected, m.correct]), [['v5', 'v1']], 'vê a alternativa que marcou, mesmo depois de removida');
  });
  it('o que está gravado chega ao cálculo: domínio e personalização mudam com o nº de alternativas', async () => {
    const d = new Client(s.baseUrl); await d.post('/api/auth/register', { name: 'D', email: 'd@t.com', password: PASS }); await d.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); const uid = one("SELECT id FROM users WHERE email = 'd@t.com'").id as number;
    const topic = one('SELECT topic_id t FROM lessons WHERE id = ?', lesson).t as number; const qs = (s.db.prepare('SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.topic_id = ? LIMIT 4').all(topic) as any[]).map((r) => r.id as number);
    qs.forEach((q, i) => insertAnswer(s.db, { userId: uid, questionId: q, correct: i < 2, day: '2026-12-20', difficulty: 'medio' }));
    const point = async () => (await d.get('/api/mastery')).body.topics.find((t: any) => t.estimate).estimate.correctedPoint; assert.equal(await point(), 0.333); s.db.exec('DROP TRIGGER answers_are_final'); s.db.prepare('UPDATE answers SET option_count = 5 WHERE user_id = ?').run(uid); assert.equal(await point(), 0.375);
    const allQ = (s.db.prepare('SELECT id FROM questions LIMIT 40').all() as any[]).map((r) => r.id as number); const ins = s.db.prepare('INSERT INTO srs_observations (user_id, question_id, local_date, elapsed_days, stability_before, retrievability, is_correct, option_count) VALUES (?, ?, ?, 6, 3, 0.8, ?, ?)'); obs(5).forEach((o, i) => ins.run(uid, allQ[i % allQ.length]!, `d${i}`, o.correct ? 1 : 0, 5));
    assert.deepEqual(getPersonalization(s.db, uid), estimateMultiplier(obs(5)));
  });
  it('planilha: coluna E opcional, gabarito E exige a coluna preenchida; exportar e reimportar preserva', async () => {
    const send = (csv: string, commit = false) => ed.raw('POST', `/api/admin/import/questions${commit ? '?commit=1' : ''}`, { body: new TextEncoder().encode(csv), headers: { 'Content-Type': 'text/csv', 'X-Filename': 'q.csv' } });
    const H = 'lesson_id;prompt;option_a;option_b;option_c;option_d;option_e;correct;explanation;difficulty;source'; const row = (p: string, e: string, k: string) => `${lesson};${p};1;2;3;4;${e};${k};porque;facil;autoral`;
    const bad = (await send([H, row('sem E', '', 'E')].join('\n'))).json; assert.deepEqual([bad.report?.validRows ?? bad.validRows, (bad.report ?? bad).issues[0].field], [0, 'correct']);
    const ok = (await send([H, row('com cinco', '5', 'E'), row('com quatro', '', 'D')].join('\n'), true)).json; const ids = (ok.report ?? ok).revisionIds as number[]; const d = ids.map((i) => JSON.parse(one('SELECT data d FROM cms_revisions WHERE id = ?', i).d)); assert.deepEqual(d.map((x) => [x.options, x.correct]), [[['1', '2', '3', '4', '5'], 4], [['1', '2', '3', '4'], 3]]);
    const old = (await send(['lesson_id;prompt;option_a;option_b;option_c;option_d;correct;explanation;difficulty;source', `${lesson};modelo antigo;1;2;3;4;A;porque;facil;autoral`].join('\n'))).json; assert.equal((old.report ?? old).validRows, 1, 'planilha antiga, sem a coluna E, continua valendo');
    await publish(data(['w1', 'w2', 'w3', 'w4', 'w5'], 4), qid); const t = parseCsv(new TextDecoder('utf-8', { ignoreBOM: true }).decode((await adm.raw('GET', `/api/admin/export/questions?lessonId=${lesson}`)).bytes)); const r = t.rows.find((x) => x[0] === String(qid))!; assert.deepEqual([r[9], r[10]], ['w5', 'E']);
  });
});
