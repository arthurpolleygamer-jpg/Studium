/** 12.8 — demonstração ponta a ponta: disciplina + tópico + aula + questão só chegam ao estudante depois de publicadas. Tudo por HTTP. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer } from './helpers';

const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });

describe('demo: conteúdo novo só aparece ao estudante após a publicação', () => {
  let s: TestServer; const C: Record<string, Client> = {};
  beforeEach(async () => {
    s = await startServer();
    for (const r of ['editor', 'reviewer', 'admin', 'student'] as Role[]) {
      C[r] = new Client(s.baseUrl);
      assert.equal((await C[r]!.post('/api/auth/register', { name: r, email: `${r}@t.com`, password: 'senha-forte-1' })).status, 201);
      s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(r, `${r}@t.com`);
    }
    assert.equal((await C.student!.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
  });
  afterEach(() => s.close());

  const catalogSubjects = async () => (await C.student!.get('/api/catalog')).body.subjects as any[];
  const hasLesson = (subs: any[], title: string) => subs.some((su) => su.topics.some((t: any) => t.lessons.some((l: any) => l.title === title)));
  async function approvePublish(type: 'lesson' | 'question', data: object) {
    const d = await C.editor!.post('/api/admin/revisions', { entityType: type, entityId: null, data }); assert.equal(d.status, 201, JSON.stringify(d.body));
    const rid = d.body.revision.id;
    assert.equal((await C.editor!.post(`/api/admin/revisions/${rid}/submit`)).status, 200);
    return { rid, approve: () => C.reviewer!.post(`/api/admin/revisions/${rid}/approve`), publish: () => C.admin!.post(`/api/admin/revisions/${rid}/publish`) };
  }

  it('disciplina → tópico → aula → questão: invisível até publicar, jogável depois, some ao arquivar', async () => {
    const goalId = one(s, "SELECT id FROM goals WHERE slug='enem'").id;
    // estrutura (só quem tem structure:manage)
    assert.equal((await C.editor!.post('/api/admin/subjects', { goalId, slug: 'filosofia-aplicada', name: 'Filosofia aplicada' })).status, 403);
    const subj = await C.admin!.post('/api/admin/subjects', { goalId, slug: 'filosofia-aplicada', name: 'Filosofia aplicada' }); assert.equal(subj.status, 201);
    const topic = await C.admin!.post('/api/admin/topics', { subjectId: subj.body.id, slug: 'etica', name: 'Ética', description: 'Fundamentos de ética' }); assert.equal(topic.status, 201);

    // aula: rascunho e em revisão ainda não existem para o aluno
    const lesson = await approvePublish('lesson', { topicId: topic.body.id, title: 'O que é ética?', summary: 'Introdução à ética.', xpReward: 20, blocks: [{ kind: 'text', body: 'Ética estuda a ação humana.' }] });
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false, 'em revisão não aparece');
    assert.equal((await lesson.approve()).status, 200);
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false, 'aprovada, mas não publicada, não aparece');
    assert.equal((await C.student!.post('/api/admin/revisions/1/publish')).status, 403, 'aluno não publica');
    const pub = await lesson.publish(); assert.equal(pub.status, 200);
    const lessonId = pub.body.revision.entityId;
    // aula publicada, mas sem questão publicada: ainda não é jogável
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false, 'sem questão publicada fica fora da trilha');
    assert.equal((await C.student!.get(`/api/lessons/${lessonId}/content`)).status, 404);

    // questão
    const q = await approvePublish('question', { lessonId, prompt: 'Ética é o estudo de quê?', explanation: 'Ela analisa os princípios que orientam a conduta humana.', difficulty: 'facil', source: 'autoral', options: ['Da conduta humana', 'Dos astros', 'Das rochas', 'Dos números'], correct: 0 });
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false);
    await q.approve();
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false, 'questão aprovada ainda não vale');
    const qp = await q.publish(); assert.equal(qp.status, 200);

    // agora o aluno vê, lê e joga
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), true);
    const content = await C.student!.get(`/api/lessons/${lessonId}/content`); assert.equal(content.status, 200);
    assert.equal(content.body.blocks[0].body, 'Ética estuda a ação humana.');
    const att = await C.student!.post(`/api/lessons/${lessonId}/attempts`); assert.equal(att.status, 200, JSON.stringify(att.body));
    const text = JSON.stringify(att.body);
    assert.ok(text.includes('Ética é o estudo de quê?'));
    assert.ok(!text.includes('is_correct') && !text.includes('Ela analisa os princípios'), 'gabarito não vaza antes de responder');

    // arquivar a única questão deixa a aula sem nada jogável
    const qid = one(s, 'SELECT id FROM questions WHERE lesson_id = ?', lessonId).id;
    assert.equal((await C.admin!.post(`/api/admin/questions/${qid}/archive`)).status, 204);
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false, 'questão arquivada não conta');
    assert.equal((await C.student!.get(`/api/lessons/${lessonId}/content`)).status, 404);
    assert.equal((await C.admin!.post(`/api/admin/questions/${qid}/restore`)).status, 204);
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), true);

    // arquivar a aula some do catálogo e do conteúdo
    assert.equal((await C.admin!.post(`/api/admin/lessons/${lessonId}/archive`)).status, 204);
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), false);
    assert.equal((await C.student!.get(`/api/lessons/${lessonId}/content`)).status, 404);
    assert.equal((await C.admin!.post(`/api/admin/lessons/${lessonId}/restore`)).status, 204);
    assert.equal(hasLesson(await catalogSubjects(), 'O que é ética?'), true);
  });
});
