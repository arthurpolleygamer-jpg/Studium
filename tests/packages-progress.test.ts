/**
 * Pacotes: atualizar o conteúdo não pode apagar, duplicar nem alterar o histórico de aprendizagem.
 * Fluxo real pela API, com banco: importa v1.0.0, o aluno responde (tentativa, resposta, XP, revisão),
 * importa v1.1.0 com conteúdo alterado e confere que o que já foi registrado continua igual.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer } from './helpers';
import { lesson, pack, question, type Spec } from './pack-builder';

describe('pacotes: atualização preserva o progresso do aluno', () => {
  let s: TestServer; const C: Record<string, Client> = {};
  const rows = (sql: string, ...a: any[]) => (s.db.prepare(sql).all(...a) as any[]).map((r) => ({ ...r })); const one = (sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
  beforeEach(async () => { s = await startServer(); for (const r of ['editor', 'reviewer', 'admin', 'student'] as Role[]) { C[r] = new Client(s.baseUrl); assert.equal((await C[r]!.post('/api/auth/register', { name: r, email: `${r}@t.com`, password: 'senha-forte-1' })).status, 201); s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`); } });
  afterEach(() => s.close());

  const send = async (spec: Spec = {}) => { const r = await C['editor']!.raw('POST', '/api/admin/packages', { body: await pack(spec), headers: { 'content-type': 'application/zip', 'x-filename': 'curso.studium' } }); assert.equal(r.status, 201, JSON.stringify(r.json)); return r.json; };
  const post = (id: number, p: string, b: object, c = 'editor') => C[c]!.post(`/api/admin/packages/${id}/${p}`, b);
  const imp = async (d: any, ids?: string[]) => { const r = await post(d.package.id, 'import', { contentIds: ids ?? d.plan.items.map((i: any) => i.contentId) }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const revs = (d: any, st: string) => d.progress.filter((p: any) => p.revisionStatus === st).map((p: any) => p.revisionId);
  const live = async (d: any) => { let x = d; for (const [a, st, c] of [['submit', 'draft', 'editor'], ['approve', 'in_review', 'reviewer'], ['publish', 'approved', 'admin']] as const) { const r = await post(x.package.id, 'advance', { action: a, revisionIds: revs(x, st), confirmAiReview: true }, c); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body.bulk.failed, [], a); x = r.body; } return x; };
  const state = (d: any) => Object.fromEntries(d.plan.items.map((i: any) => [i.contentId, i.state]));
  const ver = (n: string) => ({ package_version: n });
  const text = (t: string) => ({ blocks: [{ block_id: 'x', type: 'paragraph', data: { text: t } }] });
  const v1 = () => ({ questions: [question('q1', 'l1'), question('q2', 'l1')] });
  const v2 = (n = '1.1.0', c = '1.1.0') => ({ manifest: ver(n), questions: [question('q1', 'l1', { content_version: c, explanation: text('Explicação revista 1.1.0: 0,25 × 80 = 20.') }), question('q2', 'l1')] });

  /** O aluno acerta a lição do pacote inteira. Devolve a tentativa. */
  const study = async () => {
    const st = C['student']!; await st.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); const lessonId = one("SELECT id FROM lessons WHERE title = 'Aula l1'").id as number;
    for (let i = 0; i < 60; i++) { const nx = (await st.get('/api/trail')).body.next; assert.ok(nx, 'a lição do pacote está na trilha'); if (nx.lessonId === lessonId) break; const o = (await st.post(`/api/lessons/${nx.lessonId}/attempts`)).body; for (const q of o.questions) await st.post(`/api/attempts/${o.attemptId}/answers`, { questionId: q.id, position: one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q.id).p }); await st.post(`/api/attempts/${o.attemptId}/finish`); }
    const t = (await st.post(`/api/lessons/${lessonId}/attempts`)).body; for (const q of t.questions) assert.equal((await st.post(`/api/attempts/${t.attemptId}/answers`, { questionId: q.id, position: one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q.id).p })).status, 200);
    const f = await st.post(`/api/attempts/${t.attemptId}/finish`); assert.equal(f.status, 200, JSON.stringify(f.body)); return { lessonId, attemptId: t.attemptId as number };
  };
  const uid = () => one("SELECT id FROM users WHERE email = 'student@t.com'").id as number;
  /** Tudo o que é histórico do aluno: nenhuma coluna pode mudar numa atualização de conteúdo. */
  const history = () => JSON.stringify({
    attempts: rows('SELECT * FROM attempts ORDER BY id'), answers: rows('SELECT * FROM answers ORDER BY id'), answerReviews: rows('SELECT * FROM answer_reviews ORDER BY answer_id'),
    xp: rows('SELECT * FROM xp_events ORDER BY id'), lessonProgress: rows('SELECT * FROM user_lesson_progress ORDER BY user_id, lesson_id'), reviewItems: rows('SELECT * FROM review_items ORDER BY 1, 2'),
  });
  const xpTotal = () => one('SELECT COALESCE(SUM(amount), 0) t FROM xp_events WHERE user_id = ?', uid()).t as number;
  const refs = () => ({ lessons: rows('SELECT id FROM lessons ORDER BY id'), questions: rows('SELECT id, lesson_id FROM questions ORDER BY id'), items: rows('SELECT content_id, entity_type, entity_id FROM package_items ORDER BY content_id') });

  it('atualização de questão respondida: tentativas, respostas, XP, revisão e referências ficam como estavam', async () => {
    await live(await imp(await send(v1()))); const { lessonId, attemptId } = await study();
    const q1 = one("SELECT id, version FROM questions WHERE prompt LIKE '%(q1)%'"); const before = history(); const xp = xpTotal(); const r0 = refs();
    assert.ok(xp > 0, 'o aluno ganhou XP'); assert.equal(one('SELECT COUNT(*) n FROM answers WHERE attempt_id = ?', attemptId).n, 2); assert.equal(one('SELECT COUNT(*) n FROM answers WHERE question_id = ?', q1.id).n, 1); assert.ok(rows('SELECT * FROM answers WHERE attempt_id = ?', attemptId).every((a) => a.question_version !== null), 'a resposta guarda a versão respondida');

    const d = await send(v2()); assert.deepEqual(state(d), { l1: 'unchanged', q1: 'update', q2: 'unchanged' }); await live(await imp(d, ['q1']));
    assert.match(one('SELECT explanation e FROM questions WHERE id = ?', q1.id).e, /Explicação revista 1\.1\.0/, 'o conteúdo mudou de verdade'); assert.ok(one('SELECT version v FROM questions WHERE id = ?', q1.id).v > q1.version, 'a questão ganhou versão nova');

    assert.equal(history(), before, 'tentativas, respostas, XP, calendário de revisão e progresso da lição não mudaram'); assert.equal(xpTotal(), xp);
    assert.deepEqual(refs(), r0, 'mesmos ids de aula, de questão e de item do pacote: nada duplicado nem recriado');
    assert.equal(one('SELECT lesson_id l FROM attempts WHERE id = ?', attemptId).l, lessonId); assert.equal(one('SELECT COUNT(*) n FROM answers WHERE question_id = ?', q1.id).n, 1);
  });

  it('a resposta antiga continua apontando para a versão que foi respondida, e a tentativa nova usa a versão atual', async () => {
    await live(await imp(await send(v1()))); const { lessonId } = await study(); const q1 = one("SELECT id FROM questions WHERE prompt LIKE '%(q1)%'").id as number; const old = one('SELECT question_version v FROM answers WHERE question_id = ?', q1).v as number;
    await live(await imp(await send(v2()), ['q1'])); const now = one('SELECT version v FROM questions WHERE id = ?', q1).v as number; assert.ok(now > old); assert.equal(one('SELECT question_version v FROM answers WHERE question_id = ?', q1).v, old, 'a resposta não foi "promovida" para a versão nova');
    const hist = history(); const st = C['student']!; const t = await st.post(`/api/lessons/${lessonId}/attempts`); assert.equal(t.status, 200, JSON.stringify(t.body)); for (const q of t.body.questions) await st.post(`/api/attempts/${t.body.attemptId}/answers`, { questionId: q.id, position: one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q.id).p });
    assert.equal((await st.post(`/api/attempts/${t.body.attemptId}/finish`)).status, 200); assert.deepEqual(rows('SELECT question_version v FROM answers WHERE question_id = ? ORDER BY id', q1).map((x) => x.v), [old, now], 'a nova resposta registra a versão atual'); assert.notEqual(history(), hist, 'a tentativa nova é registrada à parte'); assert.equal(one('SELECT COUNT(*) n FROM attempts WHERE kind = ?', 'lesson').n >= 2, true);
  });

  it('atualização da própria aula respondida também não toca no histórico', async () => {
    await live(await imp(await send(v1()))); await study(); const before = history(); const r0 = refs(); const lid = one("SELECT id, version FROM lessons WHERE title = 'Aula l1'");
    const d = await send({ manifest: ver('1.1.0'), ...v1(), lessons: [lesson('l1', { content_version: '1.1.0', title: 'Aula l1 reescrita', blocks: [{ block_id: 'p1', type: 'paragraph', data: { text: 'Texto novo da aula.' } }] })] }); assert.equal(state(d)['l1'], 'update'); await live(await imp(d, ['l1']));
    assert.equal(one('SELECT title t FROM lessons WHERE id = ?', lid.id).t, 'Aula l1 reescrita', 'a aula mudou de verdade'); assert.equal(history(), before); assert.deepEqual(refs(), r0);
  });

  it('atualizar de novo e de novo: o mesmo conteúdo não duplica nada nem mexe no progresso', async () => {
    await live(await imp(await send(v1()))); await study(); const first = await live(await imp(await send(v2()), ['q1'])); const hist = history(); const r0 = refs(); const rev = one('SELECT COUNT(*) n FROM cms_revisions').n; const cnt = () => [one('SELECT COUNT(*) n FROM lessons').n, one('SELECT COUNT(*) n FROM questions').n, one('SELECT COUNT(*) n FROM package_items').n];
    assert.ok(first.package.id); const n = cnt();
    const again = await send(v2('1.1.1')); assert.deepEqual(state(again), { l1: 'unchanged', q1: 'unchanged', q2: 'unchanged' }, 'mesmo conteúdo em outro envio não vira atualização'); assert.equal((await post(again.package.id, 'import', { contentIds: ['q1'] })).status, 422, 'não há o que importar');
    assert.equal(one('SELECT COUNT(*) n FROM cms_revisions').n, rev, 'nenhuma revisão nova'); assert.deepEqual(cnt(), n); assert.equal(history(), hist); assert.deepEqual(refs(), r0);
    const up = await C['editor']!.raw('POST', '/api/admin/packages', { body: await pack(v2()), headers: { 'content-type': 'application/zip' } }); assert.equal(up.status, 409, 'o mesmo arquivo duas vezes é recusado'); assert.deepEqual(cnt(), n); assert.equal(history(), hist);
  });

  it('segunda atualização em sequência (1.1.0 → 1.2.0) mantém um registro só e preserva o histórico acumulado', async () => {
    await live(await imp(await send(v1()))); await study(); const before = history(); const r0 = refs();
    await live(await imp(await send(v2('1.1.0')), ['q1'])); const q = await send(v2('1.2.0')); assert.equal(state(q)['q1'], 'unchanged', 'o pacote 1.2.0 repete o conteúdo já importado');
    const d3 = await send({ manifest: ver('1.3.0'), questions: [question('q1', 'l1', { content_version: '1.3.0', explanation: text('Terceira explicação: 20.') }), question('q2', 'l1')] }); assert.equal(state(d3)['q1'], 'update'); await live(await imp(d3, ['q1']));
    assert.match(one("SELECT explanation e FROM questions WHERE prompt LIKE '%(q1)%'").e, /Terceira explicação/); assert.equal(history(), before); assert.deepEqual(refs(), r0);
  });

  it('proposta importada mas ainda não publicada não altera o ar nem o histórico', async () => {
    await live(await imp(await send(v1()))); await study(); const before = history(); const old = one("SELECT explanation e FROM questions WHERE prompt LIKE '%(q1)%'").e;
    const d = await imp(await send(v2()), ['q1']); assert.equal(revs(d, 'draft').length, 1); assert.equal(one("SELECT explanation e FROM questions WHERE prompt LIKE '%(q1)%'").e, old, 'o aluno continua vendo a versão publicada'); assert.equal(history(), before);
    const rid = revs(d, 'draft')[0]; assert.equal((await C['editor']!.post(`/api/admin/revisions/${rid}/discard`, {})).status, 200); assert.equal(history(), before, 'descartar a proposta também não mexe no histórico');
  });
});
