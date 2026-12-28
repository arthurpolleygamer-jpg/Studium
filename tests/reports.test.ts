import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { getDashboard, MIN_COHORT } from '../src/server/modules/cms/reports';
import { Client, startServer, type TestServer, insertAnswer } from './helpers';

const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const n = (s: TestServer, sql: string, ...a: any[]): number => one(s, sql, ...a).n;

describe('painel e relatórios editoriais (12.5)', () => {
  let s: TestServer; const C: Record<string, Client> = {}; const ID: Record<string, number> = {};
  let lessonId: number; let subjectId: number; let otherLesson: number; let otherSubject: number; let topicId: number;

  async function staff(role: Role): Promise<Client> {
    const c = new Client(s.baseUrl); const email = `${role}@t.com`;
    assert.equal((await c.post('/api/auth/register', { name: role, email, password: 'senha-forte-1' })).status, 201);
    s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email);
    ID[role] = n0(email); return c;
  }
  const n0 = (email: string) => one(s, 'SELECT id FROM users WHERE email=?', email).id;
  const qd = (over: object = {}) => ({ lessonId, prompt: `Pergunta ${Math.random()}?`, explanation: 'Porque sim.', difficulty: 'medio', source: 'autoral', options: ['a', 'b', 'c', 'd'], correct: 2, ...over });
  const dash = async (c: Client) => (await c.get('/api/admin/dashboard')).body;

  beforeEach(async () => {
    s = await startServer();
    for (const r of ['editor', 'reviewer', 'admin', 'teacher', 'student'] as Role[]) C[r] = await staff(r);
    const l = one(s, 'SELECT l.id, l.topic_id, t.subject_id FROM lessons l JOIN topics t ON t.id=l.topic_id ORDER BY l.id LIMIT 1');
    lessonId = l.id; topicId = l.topic_id; subjectId = l.subject_id;
    const o = one(s, 'SELECT l.id, t.subject_id FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE t.subject_id <> ? ORDER BY l.id LIMIT 1', subjectId);
    otherLesson = o.id; otherSubject = o.subject_id;
  });
  afterEach(() => s.close());

  it('permissões: anônimo 401, estudante 403, equipe com reports:read 200', async () => {
    for (const p of ['/api/admin/dashboard', '/api/admin/reports/coverage', '/api/admin/reports/question-usage']) {
      assert.equal((await new Client(s.baseUrl).get(p)).status, 401, p);
      assert.equal((await C.student!.get(p)).status, 403, p);
      for (const r of ['editor', 'reviewer', 'admin', 'teacher']) assert.equal((await C[r]!.get(p)).status, 200, `${r} ${p}`);
    }
  });

  it('painel: totais vivos batem com contagens diretas e com os do catálogo semeado', async () => {
    const d = await dash(C.admin!);
    assert.equal(d.scope, 'all');
    assert.equal(d.live.lessons, n(s, "SELECT COUNT(*) n FROM lessons WHERE status='published'"));
    assert.equal(d.live.questions, n(s, "SELECT COUNT(*) n FROM questions WHERE status='published'"));
    const dd = d.live.questionsByDifficulty;
    assert.equal(dd.facil + dd.medio + dd.dificil, d.live.questions);
    assert.ok(d.live.questions > 0);
    assert.deepEqual(d.open, { draft: 0, in_review: 0, approved: 0 });
    assert.deepEqual(d.reviewQueue, { waiting: 0, oldestWaitingDays: null });
  });

  it('painel acompanha o fluxo: rascunho → revisão → aprovado → publicado; "meus" e devolvidos', async () => {
    const mk = async () => (await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd() })).body.revision.id as number;
    const [a, b, c] = [await mk(), await mk(), await mk()];
    assert.deepEqual((await dash(C.editor!)).open, { draft: 3, in_review: 0, approved: 0 });
    assert.equal((await dash(C.editor!)).mine.drafts, 3);
    assert.equal((await dash(C.reviewer!)).mine.drafts, 0, 'rascunhos dos outros não são "meus"');
    for (const r of [a, b, c]) await C.editor!.post(`/api/admin/revisions/${r}/submit`);
    assert.deepEqual((await dash(C.admin!)).open, { draft: 0, in_review: 3, approved: 0 });
    assert.equal((await dash(C.admin!)).reviewQueue.waiting, 3);
    await C.reviewer!.post(`/api/admin/revisions/${a}/approve`);
    await C.reviewer!.post(`/api/admin/revisions/${b}/return`, { reason: 'ajustar' });
    let d = await dash(C.editor!);
    assert.deepEqual(d.open, { draft: 1, in_review: 1, approved: 1 }); assert.deepEqual(d.mine, { drafts: 1, returned: 1 });
    const q0 = d.live.questions;
    assert.equal((await C.admin!.post(`/api/admin/revisions/${a}/publish`)).status, 200);
    d = await dash(C.admin!);
    assert.equal(d.live.questions, q0 + 1); assert.equal(d.publishedLast7Days, 1); assert.deepEqual(d.open, { draft: 1, in_review: 1, approved: 0 });
  });

  it('questões com aviso em aberto: conta questões (não avisos), respeita o escopo do professor e some ao encerrar', async () => {
    assert.equal((await dash(C.admin!)).reportedQuestions, 0); const q1 = one(s, 'SELECT id FROM questions WHERE lesson_id = ? LIMIT 1', lessonId).id; const q2 = one(s, 'SELECT id FROM questions WHERE lesson_id = ? LIMIT 1', otherLesson).id;
    const uid = (r: string) => one(s, 'SELECT id FROM users WHERE role = ?', r).id; const add = s.db.prepare("INSERT INTO question_reports (user_id, question_id, reason, note, created_at) VALUES (?, ?, 'typo', '', '2026-12-20T00:00:00Z')"); add.run(uid('student'), q1); add.run(uid('editor'), q1); add.run(uid('student'), q2);
    s.db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)').run(uid('teacher'), subjectId);
    assert.equal((await dash(C.admin!)).reportedQuestions, 2); assert.equal((await dash(C.teacher!)).reportedQuestions, 1);
    s.db.prepare("UPDATE question_reports SET resolved_at = 'x', resolved_by = ? WHERE question_id = ?").run(uid('admin'), q1); assert.equal((await dash(C.admin!)).reportedQuestions, 1); assert.equal((await dash(C.teacher!)).reportedQuestions, 0);
  });

  it('idade da fila: dias desde o envio mais antigo (relógio injetado)', async () => {
    const r = (await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd() })).body.revision.id;
    await C.editor!.post(`/api/admin/revisions/${r}/submit`);
    const t = Date.parse(one(s, 'SELECT submitted_at t FROM cms_revisions WHERE id=?', r).t);
    const adm = { id: ID.admin!, role: 'admin' as Role };
    assert.equal(getDashboard(s.db, adm, new Date(t + 3.5 * 86_400_000)).reviewQueue.oldestWaitingDays, 3);
    assert.equal(getDashboard(s.db, adm, new Date(t + 1000)).reviewQueue.oldestWaitingDays, 0);
    assert.equal(getDashboard(s.db, adm, new Date(t - 5 * 86_400_000)).reviewQueue.oldestWaitingDays, 0, 'nunca negativo');
    // publicação fora da janela de 7 dias não conta
    s.db.prepare("UPDATE cms_revisions SET status='published', publisher_id=?, published_at=? WHERE id=?").run(ID.admin!, new Date(t - 8 * 86_400_000).toISOString(), r);
    assert.equal(getDashboard(s.db, adm, new Date(t)).publishedLast7Days, 0);
  });

  it('professor vê só as disciplinas atribuídas (painel, cobertura, uso); sem atribuição = nada, não tudo', async () => {
    const mkOther = async () => s.db.prepare("INSERT INTO cms_revisions (entity_type, entity_id, status, data, author_id) VALUES ('question', NULL, 'draft', ?, ?)")
      .run(JSON.stringify(qd({ lessonId: otherLesson })), ID.editor!);
    await mkOther();
    // sem atribuição
    let d = await dash(C.teacher!);
    assert.equal(d.scope, 'assigned_subjects'); assert.equal(d.live.lessons, 0); assert.equal(d.live.questions, 0); assert.equal(d.open.draft, 0);
    assert.deepEqual((await C.teacher!.get('/api/admin/reports/coverage')).body.subjects, []);
    assert.deepEqual((await C.teacher!.get('/api/admin/reports/question-usage')).body.items, []);
    // atribui a disciplina principal
    s.db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)').run(ID.teacher!, subjectId);
    d = await dash(C.teacher!);
    assert.equal(d.live.lessons, n(s, "SELECT COUNT(*) n FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE l.status='published' AND t.subject_id=?", subjectId));
    assert.equal(d.live.questions, n(s, "SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id=q.lesson_id JOIN topics t ON t.id=l.topic_id WHERE q.status='published' AND t.subject_id=?", subjectId));
    assert.ok(d.live.questions < (await dash(C.admin!)).live.questions);
    assert.equal(d.open.draft, 0, 'rascunho da outra disciplina não aparece');
    await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd() });
    assert.equal((await dash(C.teacher!)).open.draft, 1);
    assert.equal((await dash(C.admin!)).open.draft, 2);
    assert.deepEqual((await C.teacher!.get('/api/admin/reports/coverage')).body.subjects.map((x: any) => x.subjectId), [subjectId]);
    const usage = (await C.teacher!.get('/api/admin/reports/question-usage?limit=200')).body.items;
    assert.ok(usage.length > 0 && usage.every((u: any) => one(s, 'SELECT t.subject_id s FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE l.id=?', u.lessonId).s === subjectId));
    assert.equal(otherSubject === subjectId, false);
  });

  it('cobertura: contagens por lição/tópico, sinaliza tópico invisível ao aluno e lição com poucas questões', async () => {
    const cov = async () => (await C.admin!.get('/api/admin/reports/coverage')).body.subjects as any[];
    const find = (subs: any[], tid: number) => subs.flatMap((x) => x.topics).find((t: any) => t.topicId === tid);
    let t = find(await cov(), topicId);
    const live = n(s, "SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id=q.lesson_id WHERE q.status='published' AND l.topic_id=?", topicId);
    assert.equal(t.publishedQuestions, live); assert.equal(t.visibleToStudents, true);
    // deixa a primeira lição do tópico com 1 questão publicada: baixa cobertura
    const lid = t.lessons[0].lessonId;
    s.db.prepare("UPDATE questions SET status='archived' WHERE lesson_id=? AND id NOT IN (SELECT id FROM questions WHERE lesson_id=? AND status='published' ORDER BY id LIMIT 1)").run(lid, lid);
    t = find(await cov(), topicId);
    assert.equal(t.lessons.find((l: any) => l.lessonId === lid).publishedQuestions, 1);
    assert.equal(t.lessons.find((l: any) => l.lessonId === lid).low, true);
    assert.ok(t.flags.includes('low_question_count'));
    // limite exato: 3 questões publicadas NÃO é baixa; 2 é
    s.db.prepare("UPDATE questions SET status='published' WHERE lesson_id=? AND id IN (SELECT id FROM questions WHERE lesson_id=? ORDER BY id LIMIT 3)").run(lid, lid);
    t = find(await cov(), topicId);
    const pubN = t.lessons.find((l: any) => l.lessonId === lid).publishedQuestions;
    assert.equal(t.lessons.find((l: any) => l.lessonId === lid).low, pubN < 3);
    s.db.prepare("UPDATE questions SET status='archived' WHERE lesson_id=? AND id NOT IN (SELECT id FROM questions WHERE lesson_id=? AND status='published' ORDER BY id LIMIT 3)").run(lid, lid);
    t = find(await cov(), topicId);
    assert.deepEqual([t.lessons.find((l: any) => l.lessonId === lid).publishedQuestions, t.lessons.find((l: any) => l.lessonId === lid).low], [3, false]);
    s.db.prepare("UPDATE questions SET status='archived' WHERE lesson_id=? AND id IN (SELECT id FROM questions WHERE lesson_id=? AND status='published' ORDER BY id LIMIT 1)").run(lid, lid);
    t = find(await cov(), topicId);
    assert.deepEqual([t.lessons.find((l: any) => l.lessonId === lid).publishedQuestions, t.lessons.find((l: any) => l.lessonId === lid).low], [2, true]);
    // arquiva TODAS as questões do tópico: some do aluno
    s.db.prepare("UPDATE questions SET status='archived' WHERE lesson_id IN (SELECT id FROM lessons WHERE topic_id=?)").run(topicId);
    t = find(await cov(), topicId);
    assert.equal(t.visibleToStudents, false); assert.ok(t.flags.includes('invisible_to_students')); assert.equal(t.publishedQuestions, 0);
    // lição arquivada não conta como publicada nem gera alerta de baixa
    s.db.prepare("UPDATE lessons SET status='archived' WHERE topic_id=?").run(topicId);
    t = find(await cov(), topicId);
    assert.equal(t.publishedLessons, 0); assert.ok(t.lessons.every((l: any) => l.status === 'archived' && !l.low));
  });

  function answers(questionId: number, users: number, perUser: number, correctEvery: number) {
    const q = one(s, 'SELECT q.id, l.topic_id, q.difficulty FROM questions q JOIN lessons l ON l.id=q.lesson_id WHERE q.id=?', questionId);
    let k = 0;
    for (let u = 0; u < users; u++) {
      const uid = s.db.prepare("INSERT INTO users (email,name,password_hash) VALUES (?,?, 'h')").run(`u${questionId}_${u}_${Math.random()}@x.co`, `U${u}`).lastInsertRowid as number;
      for (let a = 0; a < perUser; a++, k++) {
        insertAnswer(s.db, { userId: uid, questionId, correct: k % correctEvery === 0, day: '2026-12-01' });
      }
    }
  }

  it('uso das questões: abaixo da coorte mínima NÃO sai número nenhum; ao atingir, mostra agregado', async () => {
    const qs = s.db.prepare("SELECT id FROM questions WHERE status='published' ORDER BY id LIMIT 4").all() as { id: number }[];
    answers(qs[0]!.id, MIN_COHORT - 1, 3, 1);   // 9 estudantes, 27 respostas, 100% → oculto
    answers(qs[1]!.id, MIN_COHORT, 1, 2);       // 10 estudantes, 10 respostas, 5 certas → 50%
    answers(qs[2]!.id, MIN_COHORT, 2, 100);     // 20 respostas, só a 1ª certa (k=0) → 5% → difícil demais
    answers(qs[3]!.id, MIN_COHORT, 1, 1);       // 100% → fácil demais
    const r = (await C.admin!.get('/api/admin/reports/question-usage?limit=200')).body;
    assert.equal(r.minCohort, MIN_COHORT);
    const by = (id: number) => r.items.find((x: any) => x.questionId === id);
    assert.deepEqual([by(qs[0]!.id).students, by(qs[0]!.id).answers, by(qs[0]!.id).accuracyPercent, by(qs[0]!.id).flag], [null, null, null, null]);
    assert.deepEqual([by(qs[1]!.id).students, by(qs[1]!.id).answers, by(qs[1]!.id).accuracyPercent, by(qs[1]!.id).flag], [10, 10, 50, null]);
    assert.deepEqual([by(qs[2]!.id).answers, by(qs[2]!.id).accuracyPercent, by(qs[2]!.id).flag], [20, 5, 'too_hard']);
    assert.deepEqual([by(qs[3]!.id).accuracyPercent, by(qs[3]!.id).flag], [100, 'too_easy']);
    // limite de "fácil demais": 97% sinaliza; exatamente 95% não (estritamente maior que 95)
    const qe = (s.db.prepare("SELECT id FROM questions WHERE status='published' AND id NOT IN (?,?,?,?) ORDER BY id LIMIT 1").get(qs[0]!.id, qs[1]!.id, qs[2]!.id, qs[3]!.id) as { id: number }).id;
    answers(qe, 10, 10, 1);
    s.db.exec('DROP TRIGGER answers_are_final'); // só aqui, para montar a fronteira: em uso, resposta corrigida não muda
    const zero = (k: number) => s.db.prepare('UPDATE answers SET is_correct = 0 WHERE id IN (SELECT id FROM answers WHERE question_id = ? ORDER BY id LIMIT ?)').run(qe, k);
    zero(3);
    const acc = async () => (await C.admin!.get('/api/admin/reports/question-usage?limit=200')).body.items.find((x: any) => x.questionId === qe);
    assert.deepEqual([(await acc()).accuracyPercent, (await acc()).flag], [97, 'too_easy']);
    zero(5);
    assert.deepEqual([(await acc()).accuracyPercent, (await acc()).flag], [95, null]);
    // questão sem nenhuma resposta: "sem dados", nunca 0%
    const none = r.items.find((x: any) => ![qs[0], qs[1], qs[2], qs[3]].some((q) => q!.id === x.questionId));
    assert.equal(none.accuracyPercent, null);
    // nenhum campo identifica estudante
    assert.doesNotMatch(JSON.stringify(r), /@x\.co|userId|user_id|email/);
  });

  it('uso das questões: muitas respostas de POUCOS estudantes continua oculto; filtros e validação de parâmetros', async () => {
    const q = (s.db.prepare("SELECT id FROM questions WHERE status='published' ORDER BY id LIMIT 1").get() as { id: number }).id;
    answers(q, 2, 50, 1);
    const r = (await C.admin!.get(`/api/admin/reports/question-usage?lessonId=${one(s, 'SELECT lesson_id l FROM questions WHERE id=?', q).l}`)).body;
    assert.equal(r.items.find((x: any) => x.questionId === q).accuracyPercent, null);
    assert.ok(r.items.every((x: any) => x.lessonId === one(s, 'SELECT lesson_id l FROM questions WHERE id=?', q).l));
    s.db.prepare("UPDATE questions SET status='archived' WHERE id=?").run(q);
    assert.ok(!(await C.admin!.get('/api/admin/reports/question-usage?limit=200')).body.items.some((x: any) => x.questionId === q), 'arquivadas não entram');
    for (const bad of ['lessonId=0', 'lessonId=abc', 'limit=0', 'limit=201', 'offset=-1']) assert.equal((await C.admin!.get(`/api/admin/reports/question-usage?${bad}`)).status, 400, bad);
    const p1 = (await C.admin!.get('/api/admin/reports/question-usage?limit=2&offset=0')).body.items;
    const p2 = (await C.admin!.get('/api/admin/reports/question-usage?limit=2&offset=2')).body.items;
    assert.equal(p1.length, 2); assert.ok(p2.length > 0 && p1.every((a: any) => p2.every((b: any) => b.questionId !== a.questionId)));
  });
});
