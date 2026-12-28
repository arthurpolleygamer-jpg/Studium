import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { Client, startServer, type TestServer } from './helpers';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const one = (s: TestServer, sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });

describe('API do CMS', () => {
  let s: TestServer;
  const C: Record<string, Client> = {};
  const ID: Record<string, number> = {};
  let lessonId: number; let topicId: number; let subjectId: number; let otherSubject: number; let otherLesson: number;

  async function staff(role: Role, email = `${role}@t.com`): Promise<Client> {
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: role, email, password: 'senha-forte-1' })).status, 201);
    s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email);
    ID[email] = one(s, 'SELECT id FROM users WHERE email=?', email).id;
    return c;
  }
  const qd = (over: object = {}) => ({ lessonId, prompt: 'Pergunta via API?', explanation: 'Porque sim.', difficulty: 'medio', source: 'autoral', options: ['a', 'b', 'c', 'd'], correct: 2, ...over });
  /** editor rascunha → envia; revisor aprova; admin publica (tudo por HTTP) */
  async function publishViaApi(type: 'lesson' | 'question', data: object, entityId: number | null = null) {
    const d = await C.editor!.post('/api/admin/revisions', { entityType: type, entityId, data });
    assert.equal(d.status, 201, JSON.stringify(d.body));
    const rid = d.body.revision.id;
    assert.equal((await C.editor!.post(`/api/admin/revisions/${rid}/submit`)).status, 200);
    assert.equal((await C.reviewer!.post(`/api/admin/revisions/${rid}/approve`)).status, 200);
    const p = await C.admin!.post(`/api/admin/revisions/${rid}/publish`);
    assert.equal(p.status, 200, JSON.stringify(p.body));
    return p.body.revision;
  }

  beforeEach(async () => {
    s = await startServer();
    for (const r of ['editor', 'reviewer', 'admin', 'teacher', 'student'] as Role[]) C[r] = await staff(r);
    assert.equal((await C.student!.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
    const l = one(s, 'SELECT l.id, l.topic_id, t.subject_id FROM lessons l JOIN topics t ON t.id=l.topic_id ORDER BY l.id LIMIT 1');
    lessonId = l.id; topicId = l.topic_id; subjectId = l.subject_id;
    const o = one(s, 'SELECT l.id, t.subject_id FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE t.subject_id <> ? ORDER BY l.id LIMIT 1', subjectId);
    otherLesson = o.id; otherSubject = o.subject_id;
  });
  afterEach(() => s.close());

  it('estudante 403 e anônimo 401 em TODAS as rotas administrativas novas', async () => {
    const anon = new Client(s.baseUrl);
    const routes: [string, string][] = [
      ['GET', '/api/admin/structure'], ['POST', '/api/admin/subjects'], ['POST', '/api/admin/topics'],
      ['GET', '/api/admin/users/1/subjects'], ['PUT', '/api/admin/users/1/subjects'],
      ['GET', '/api/admin/revisions'], ['GET', '/api/admin/revisions/1'], ['POST', '/api/admin/revisions'], ['PUT', '/api/admin/revisions/1'],
      ['POST', '/api/admin/revisions/1/submit'], ['POST', '/api/admin/revisions/1/approve'], ['POST', '/api/admin/revisions/1/return'],
      ['POST', '/api/admin/revisions/1/publish'], ['POST', '/api/admin/revisions/1/discard'],
      ['POST', '/api/admin/lessons/1/archive'], ['POST', '/api/admin/lessons/1/restore'], ['POST', '/api/admin/questions/1/archive'], ['POST', '/api/admin/questions/1/restore'],
      ['GET', '/api/admin/banks'], ['POST', '/api/admin/banks'], ['PUT', '/api/admin/banks/1/rights'],
      ['GET', '/api/admin/references'], ['POST', '/api/admin/references'], ['POST', '/api/admin/references/1/verify'], ['POST', '/api/admin/media'],
    ];
    for (const [m, p] of routes) {
      const a = await anon.request(m, p, m === 'GET' ? undefined : {});
      assert.equal(a.status, 401, `${m} ${p} anônimo`);
      const b = await C.student!.request(m, p, m === 'GET' ? undefined : {});
      assert.equal(b.status, 403, `${m} ${p} estudante`);
    }
    assert.equal((await anon.get('/api/lessons/1/content')).status, 401);
    assert.equal((await anon.get('/api/media/1')).status, 401);
  });

  it('fluxo completo por HTTP: criar → enviar → aprovar → publicar; o aluno só vê depois', async () => {
    const before = (await C.student!.get('/api/trail')).body;
    const d = await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd() });
    assert.equal(d.status, 201);
    const rid = d.body.revision.id;
    await C.editor!.post(`/api/admin/revisions/${rid}/submit`); await C.reviewer!.post(`/api/admin/revisions/${rid}/approve`);
    const start1 = await C.student!.post(`/api/lessons/${lessonId}/attempts`);
    assert.equal(start1.body.questions.some((q: any) => q.prompt === 'Pergunta via API?'), false, 'aprovada ainda não é pública');
    const p = await C.admin!.post(`/api/admin/revisions/${rid}/publish`);
    assert.equal(p.body.revision.status, 'published');
    const start2 = await C.student!.post(`/api/lessons/${lessonId}/attempts`);
    assert.equal(start2.body.questions.some((q: any) => q.prompt === 'Pergunta via API?'), true);
    void before;
  });

  it('permissões HTTP por papel: editor não aprova/publica; revisor não rascunha; erros de estado 409; validação 422', async () => {
    const d = await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd({ options: ['a', 'b'] }) });
    const rid = d.body.revision.id;
    assert.equal((await C.reviewer!.post('/api/admin/revisions', { entityType: 'question', entityId: null })).status, 403);
    const bad = await C.editor!.post(`/api/admin/revisions/${rid}/submit`);
    assert.equal(bad.status, 422); assert.equal(bad.body.error.code, 'validation_failed');
    assert.ok(bad.body.error.details.some((x: any) => x.field === 'options'));
    assert.equal((await C.editor!.put(`/api/admin/revisions/${rid}`, { data: qd() })).status, 200);
    await C.editor!.post(`/api/admin/revisions/${rid}/submit`);
    assert.equal((await C.editor!.post(`/api/admin/revisions/${rid}/approve`)).status, 403);
    assert.equal((await C.editor!.post(`/api/admin/revisions/${rid}/publish`)).status, 403);
    assert.equal((await C.admin!.post(`/api/admin/revisions/${rid}/publish`)).status, 409);
    assert.equal((await C.reviewer!.post(`/api/admin/revisions/${rid}/return`, { reason: '' })).status, 400);
    assert.equal((await C.reviewer!.post(`/api/admin/revisions/${rid}/return`, { reason: 'Falta fonte.' })).body.revision.reviewNote, 'Falta fonte.');
    assert.equal((await C.editor!.get('/api/admin/revisions/99999')).status, 404);
    assert.equal((await C.editor!.get('/api/admin/revisions/abc')).status, 400);
  });

  it('corpo inválido: campos extras, tipos errados e entityType desconhecido dão 400', async () => {
    for (const body of [{ entityType: 'topic', entityId: null }, { entityType: 'question', entityId: 'x' }, { entityType: 'question', entityId: null, hack: 1 }, { entityType: 'question', entityId: null, data: 'texto' }]) {
      assert.equal((await C.editor!.post('/api/admin/revisions', body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await C.editor!.get('/api/admin/revisions?status=xx')).status, 400);
    assert.equal((await C.editor!.get('/api/admin/revisions?limit=0')).status, 400);
  });

  it('listagem de revisões filtra por status/tipo/entidade', async () => {
    await publishViaApi('question', qd());
    await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd({ prompt: 'Rascunho aberto?' }) });
    const drafts = (await C.editor!.get('/api/admin/revisions?status=draft')).body.revisions;
    assert.equal(drafts.length, 1); assert.equal(drafts[0].data.prompt, 'Rascunho aberto?');
    const pubs = (await C.editor!.get('/api/admin/revisions?status=published&entityType=question&limit=1')).body.revisions;
    assert.equal(pubs.length, 1);
  });

  describe('escopo do professor por disciplina', () => {
    beforeEach(async () => {
      assert.equal((await C.admin!.put(`/api/admin/users/${ID['teacher@t.com']}/subjects`, { subjectIds: [subjectId] })).status, 200);
    });
    it('só o admin atribui; só a professores; disciplina inexistente é recusada', async () => {
      assert.equal((await C.editor!.put(`/api/admin/users/${ID['teacher@t.com']}/subjects`, { subjectIds: [] })).status, 403);
      assert.equal((await C.teacher!.put(`/api/admin/users/${ID['teacher@t.com']}/subjects`, { subjectIds: [otherSubject] })).status, 403);
      assert.equal((await C.admin!.put(`/api/admin/users/${ID['editor@t.com']}/subjects`, { subjectIds: [subjectId] })).status, 422);
      assert.equal((await C.admin!.put(`/api/admin/users/${ID['teacher@t.com']}/subjects`, { subjectIds: [99999] })).status, 422);
      assert.deepEqual((await C.admin!.get(`/api/admin/users/${ID['teacher@t.com']}/subjects`)).body.subjectIds, [subjectId]);
    });
    it('professor rascunha na sua disciplina e é barrado nas outras (criar, editar, mover)', async () => {
      assert.equal((await C.teacher!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd() })).status, 201);
      assert.equal((await C.teacher!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd({ lessonId: otherLesson }) })).status, 403);
      assert.equal((await C.teacher!.post('/api/admin/revisions', { entityType: 'question', entityId: null })).status, 403, 'sem alvo declarado: negado');
      const q = one(s, 'SELECT id FROM questions WHERE lesson_id = ? LIMIT 1', otherLesson).id;
      assert.equal((await C.teacher!.post('/api/admin/revisions', { entityType: 'question', entityId: q })).status, 403, 'editar questão de outra disciplina');
      const own = one(s, 'SELECT id FROM questions WHERE lesson_id = ? LIMIT 1', lessonId).id;
      assert.equal((await C.teacher!.post('/api/admin/revisions', { entityType: 'question', entityId: own, data: { lessonId: otherLesson } })).status, 403, 'mover para outra disciplina');
    });
    it('professor não edita/envia/descarta rascunho de outra disciplina nem o enxerga; vê só o seu', async () => {
      const foreign = (await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd({ lessonId: otherLesson }) })).body.revision.id;
      assert.equal((await C.teacher!.get(`/api/admin/revisions/${foreign}`)).status, 404);
      assert.equal((await C.teacher!.put(`/api/admin/revisions/${foreign}`, { data: qd({ lessonId: otherLesson }) })).status, 403);
      assert.equal((await C.teacher!.post(`/api/admin/revisions/${foreign}/submit`)).status, 403);
      assert.equal((await C.teacher!.post(`/api/admin/revisions/${foreign}/discard`)).status, 403);
      const mine = (await C.teacher!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd() })).body.revision.id;
      const list = (await C.teacher!.get('/api/admin/revisions?status=draft')).body.revisions;
      assert.deepEqual(list.map((r: any) => r.id), [mine]);
      const hist = (await C.teacher!.get('/api/admin/revisions?limit=200')).body.revisions;
      assert.ok(hist.length > 1 && hist.every((r: any) => [r.data.topicId, r.data.lessonId].some((v) => v !== undefined)));
      const subjOf = (r: any) => r.entityType === 'lesson' ? one(s, 'SELECT subject_id x FROM topics WHERE id=?', r.data.topicId).x : one(s, 'SELECT t.subject_id x FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE l.id=?', r.data.lessonId).x;
      assert.ok(hist.every((r: any) => subjOf(r) === subjectId), 'histórico só da disciplina atribuída');
      // professor não consegue "fugir" editando seu rascunho para outra disciplina
      assert.equal((await C.teacher!.put(`/api/admin/revisions/${mine}`, { data: qd({ lessonId: otherLesson }) })).status, 403);
      assert.equal((await C.teacher!.post(`/api/admin/revisions/${mine}/submit`)).status, 200);
      assert.equal((await C.teacher!.post(`/api/admin/revisions/${mine}/approve`)).status, 403);
    });
    it('estrutura mostra ao professor apenas as disciplinas atribuídas; sem atribuição, nada', async () => {
      const t = (await C.teacher!.get('/api/admin/structure')).body.subjects;
      assert.deepEqual(t.map((x: any) => x.id), [subjectId]);
      const all = (await C.admin!.get('/api/admin/structure')).body.subjects;
      assert.ok(all.length > 1);
      await C.admin!.put(`/api/admin/users/${ID['teacher@t.com']}/subjects`, { subjectIds: [] });
      assert.equal((await C.teacher!.get('/api/admin/structure')).body.subjects.length, 0);
      assert.deepEqual((await C.teacher!.get('/api/admin/revisions?limit=200')).body.revisions, []);
    });
  });

  it('disciplina e tópico novos: só admin+, slug validado, pré-requisito do mesmo objetivo; demo ponta a ponta', async () => {
    const goal = one(s, "SELECT id FROM goals WHERE available = 1 ORDER BY position LIMIT 1").id;
    assert.equal((await C.editor!.post('/api/admin/subjects', { goalId: goal, slug: 'astronomia', name: 'Astronomia' })).status, 403);
    assert.equal((await C.admin!.post('/api/admin/subjects', { goalId: goal, slug: 'Astro!', name: 'x' })).status, 400);
    assert.equal((await C.admin!.post('/api/admin/subjects', { goalId: 99999, slug: 'astronomia', name: 'Astronomia' })).status, 404);
    const sub = await C.admin!.post('/api/admin/subjects', { goalId: goal, slug: 'astronomia', name: 'Astronomia' });
    assert.equal(sub.status, 201);
    assert.equal((await C.admin!.post('/api/admin/subjects', { goalId: goal, slug: 'astronomia', name: 'Outra' })).status, 409);
    assert.equal((await C.admin!.post('/api/admin/topics', { subjectId: sub.body.id, slug: 'cinematica', name: 'Cinemática', description: 'Movimento.', prerequisiteTopicId: 99999 })).status, 422);
    const top = await C.admin!.post('/api/admin/topics', { subjectId: sub.body.id, slug: 'cinematica', name: 'Cinemática', description: 'Movimento.' });
    assert.equal(top.status, 201);
    assert.equal((await C.admin!.post('/api/admin/topics', { subjectId: sub.body.id, slug: 'cinematica', name: 'x', description: 'y' })).status, 409);

    // disciplina nova ainda invisível ao aluno (sem lição publicada)
    const subjectsOf = async () => (await C.student!.get('/api/trail')).body.subjects?.map((x: any) => x.name) ?? [];
    assert.equal((await subjectsOf()).includes('Astronomia'), false);
    const lesson = await publishViaApi('lesson', { topicId: top.body.id, title: 'Velocidade média', summary: 'Distância sobre tempo.', xpReward: 20 });
    assert.equal((await subjectsOf()).includes('Astronomia'), false, 'lição sem questões ainda não aparece');
    for (const p of ['Q1?', 'Q2?', 'Q3?']) await publishViaApi('question', { lessonId: lesson.entityId, prompt: p, explanation: 'Ok.', difficulty: 'facil', source: 'autoral', options: ['1', '2', '3', '4'], correct: 0 });
    assert.equal((await subjectsOf()).includes('Astronomia'), true);
    // reexecutar o seed não apaga o que o CMS criou
    const { seedContent } = await import('../src/server/modules/content/seed');
    const { goals } = await import('../src/server/modules/content/enem');
    seedContent(s.db, goals);
    assert.equal((await subjectsOf()).includes('Astronomia'), true);
    const structure = (await C.admin!.get('/api/admin/structure')).body.subjects.find((x: any) => x.name === 'Astronomia');
    assert.deepEqual(structure.topics[0].lessons[0].questions, { total: 3, published: 3 });
  });

  it('arquivar/restaurar por HTTP: só admin+, 404 inexistente, some e volta para o aluno', async () => {
    assert.equal((await C.editor!.post(`/api/admin/lessons/${lessonId}/archive`)).status, 403);
    assert.equal((await C.admin!.post('/api/admin/lessons/99999/archive')).status, 404);
    assert.equal((await C.admin!.post(`/api/admin/lessons/${lessonId}/archive`)).status, 204);
    assert.equal((await C.student!.get(`/api/lessons/${lessonId}/content`)).status, 404);
    assert.equal((await C.admin!.post(`/api/admin/lessons/${lessonId}/restore`)).status, 204);
    assert.equal((await C.student!.get(`/api/lessons/${lessonId}/content`)).status, 200);
  });

  it('tópico esvaziado por arquivamento some da trilha e quem dependia dele herda o pré-requisito', async () => {
    const chain = one(s, `SELECT x.node_id xid, w.node_id xpre, y.node_id yid, n.slug yslug
                            FROM path_stages x JOIN path_stage_requirements rx ON rx.stage_id = x.id JOIN path_stages w ON w.id = rx.requires_stage_id
                            JOIN path_stage_requirements ry ON ry.requires_stage_id = x.id JOIN path_stages y ON y.id = ry.stage_id JOIN curriculum_nodes n ON n.id = y.node_id
                           WHERE EXISTS (SELECT 1 FROM lessons l WHERE l.topic_id = y.node_id) LIMIT 1`);
    assert.ok(chain.xid, 'o conteúdo real tem uma cadeia A → X → Y');
    const slugOf = (id: number) => one(s, 'SELECT slug FROM topics WHERE id=?', id).slug;
    const topics = async () => (await C.student!.get('/api/trail')).body.subjects.flatMap((x: any) => x.topics);
    const y0 = (await topics()).find((t: any) => t.slug === chain.yslug);
    assert.deepEqual(y0.prerequisites.map((p: any) => p.slug), [slugOf(chain.xid)]);
    for (const l of s.db.prepare('SELECT id FROM lessons WHERE topic_id = ?').all(chain.xid) as { id: number }[]) await C.admin!.post(`/api/admin/lessons/${l.id}/archive`);
    const after = await topics();
    assert.equal(after.some((t: any) => t.slug === one(s, 'SELECT slug FROM topics WHERE id=?', chain.xid).slug), false, 'X some');
    assert.deepEqual(after.find((t: any) => t.slug === chain.yslug).prerequisites.map((p: any) => p.slug), [slugOf(chain.xpre)], 'Y herda o pré-requisito de X');
  });

  describe('bancos e referências por HTTP', () => {
    it('banco oficial: criar, direitos, e bloqueio/liberação na publicação', async () => {
      const b = await C.admin!.post('/api/admin/banks', { slug: 'enem-2022', name: 'ENEM 2022', kind: 'official', institution: 'INEP' });
      assert.equal(b.status, 201); assert.equal(b.body.bank.rightsStatus, 'unverified');
      assert.equal((await C.editor!.post('/api/admin/banks', { slug: 'x', name: 'x', kind: 'official' })).status, 403);
      const d = await C.editor!.post('/api/admin/revisions', { entityType: 'question', entityId: null, data: qd({ origin: 'official', bankId: b.body.bank.id, year: 2022 }) });
      assert.equal((await C.editor!.post(`/api/admin/revisions/${d.body.revision.id}/submit`)).status, 422);
      assert.equal((await C.admin!.put(`/api/admin/banks/${b.body.bank.id}/rights`, { status: 'cleared', note: '' })).status, 400);
      assert.equal((await C.admin!.put(`/api/admin/banks/${b.body.bank.id}/rights`, { status: 'cleared', note: 'Parecer 1' })).status, 200);
      assert.equal((await C.editor!.post(`/api/admin/revisions/${d.body.revision.id}/submit`)).status, 200);
      assert.equal((await C.editor!.get('/api/admin/banks')).body.banks.length, 2);
    });
    it('referência: cadastrar, não verificar a própria, verificar por revisor', async () => {
      const r = await C.editor!.post('/api/admin/references', { title: 'LDB', kind: 'book', url: 'https://example.org/ldb' });
      assert.equal(r.status, 201); assert.equal(r.body.reference.verified, false);
      assert.equal((await C.editor!.post('/api/admin/references', { title: 'x', kind: 'site', url: 'javascript:1' })).status, 400);
      assert.equal((await C.editor!.post(`/api/admin/references/${r.body.reference.id}/verify`)).status, 403);
      assert.equal((await C.reviewer!.post(`/api/admin/references/${r.body.reference.id}/verify`)).body.reference.verified, true);
      assert.equal((await C.editor!.get('/api/admin/references')).body.references.length, 1);
    });
  });

  describe('imagens e conteúdo da aula', () => {
    const up = (c: Client, bytes: Uint8Array, over: Record<string, string> = {}) =>
      c.raw('POST', '/api/admin/media', { body: bytes, headers: { 'Content-Type': 'image/png', 'X-Alt-Text': encodeURIComponent('Gráfico de barras'), ...over } });

    it('upload valida conteúdo, tamanho, tipo de requisição e alt; resposta traz URL', async () => {
      const ok = await up(C.editor!, PNG);
      assert.equal(ok.status, 201); assert.equal(ok.json.media.mime, 'image/png'); assert.equal(ok.json.media.url, `/api/media/${ok.json.media.id}`);
      assert.equal((await up(C.editor!, PNG)).json.media.id, ok.json.media.id, 'mesma imagem, mesmo id');
      assert.equal((await up(C.editor!, new TextEncoder().encode('<svg onload=alert(1)>'), { 'Content-Type': 'image/png' })).status, 415);
      assert.equal((await up(C.editor!, PNG, { 'Content-Type': 'text/plain' })).status, 415);
      assert.equal((await up(C.editor!, PNG, { 'Content-Type': 'application/json' })).status, 415);
      assert.equal((await up(C.editor!, PNG, { 'X-Alt-Text': '' })).status, 400);
      assert.equal((await up(C.editor!, PNG, { 'X-Alt-Text': '%E0%A4%A' })).status, 400);
      const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set(PNG);
      assert.equal((await up(C.editor!, big)).status, 413);
      assert.equal((await up(C.reviewer!, PNG)).status, 403);
      assert.equal((await up(C.student!, PNG)).status, 403);
    });

    it('upload em partes (sem Content-Length) também respeita o limite de 2 MB', async () => {
      const big = new Uint8Array(2 * 1024 * 1024 + 10); big.set(PNG);
      const stream = new ReadableStream({ start(c) { for (let i = 0; i < big.length; i += 65536) c.enqueue(big.slice(i, i + 65536)); c.close(); } });
      const cookie = [...(C.editor as any).cookies].map(([k, v]: [string, string]) => `${k}=${v}`).join('; ');
      const res = await fetch(s.baseUrl + '/api/admin/media', { method: 'POST', body: stream as any, duplex: 'half', headers: { 'Content-Type': 'image/png', 'X-Alt-Text': 'x', Cookie: cookie } } as any).catch(() => null);
      // o servidor responde 413 (ou encerra a conexão); em nenhum caso grava a imagem
      if (res) assert.equal(res.status, 413);
      assert.equal(one(s, 'SELECT COUNT(*) n FROM media').n, 0);
    });

    it('serviço de atribuição de disciplinas exige permissão (defesa em profundidade)', async () => {
      const { setTeacherSubjects } = await import('../src/server/modules/cms/structure');
      assert.throws(() => setTeacherSubjects(s.db, { id: ID['editor@t.com']!, role: 'editor' }, ID['teacher@t.com']!, [subjectId]), (e: any) => e.status === 403);
    });

    it('imagem só chega ao aluno via lição publicada; cabeçalhos seguros; bytes idênticos', async () => {
      const m = (await up(C.editor!, PNG)).json.media;
      assert.equal((await C.student!.raw('GET', m.url)).status, 404, 'não usada em lição publicada');
      const staffView = await C.editor!.raw('GET', m.url);
      assert.equal(staffView.status, 200); assert.deepEqual([...staffView.bytes], [...PNG]);
      const lesson = await publishViaApi('lesson', { topicId, title: 'Com imagem', summary: 'Resumo.', xpReward: 20, blocks: [{ kind: 'text', body: '# Olá' }, { kind: 'image', body: 'Legenda', mediaId: m.id }] });
      await publishViaApi('question', { lessonId: lesson.entityId, prompt: 'Q?', explanation: 'Ok.', difficulty: 'facil', source: 'autoral', options: ['1', '2', '3', '4'], correct: 0 });
      const view = await C.student!.raw('GET', m.url);
      assert.equal(view.status, 200); assert.deepEqual([...view.bytes], [...PNG]);
      assert.equal(view.headers.get('content-type'), 'image/png');
      assert.equal(view.headers.get('x-content-type-options'), 'nosniff');
      assert.match(view.headers.get('content-security-policy') ?? '', /sandbox/);
      assert.equal((await C.student!.get('/api/media/99999')).status, 404);
      assert.equal((await C.student!.get('/api/media/abc')).status, 400);

      const content = (await C.student!.get(`/api/lessons/${lesson.entityId}/content`)).body;
      assert.equal(content.title, 'Com imagem');
      assert.deepEqual(content.blocks.map((b: any) => b.kind), ['text', 'image']);
      assert.deepEqual(content.blocks[1].image, { url: m.url, alt: 'Gráfico de barras' });
      assert.equal(content.blocks[0].image, null);
      // arquivar a lição esconde conteúdo e imagem do aluno
      await C.admin!.post(`/api/admin/lessons/${lesson.entityId}/archive`);
      assert.equal((await C.student!.get(`/api/lessons/${lesson.entityId}/content`)).status, 404);
      assert.equal((await C.student!.raw('GET', m.url)).status, 404);
    });

    it('conteúdo da aula: lição sem questão publicada ou inexistente → 404; lição seed sem blocos → lista vazia', async () => {
      assert.equal((await C.student!.get('/api/lessons/99999/content')).status, 404);
      assert.deepEqual((await C.student!.get(`/api/lessons/${lessonId}/content`)).body.blocks, []);
    });
  });
});
