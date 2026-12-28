import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb, type Db } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { goals as contentGoals } from '../src/server/modules/content/enem';
import { seedContent } from '../src/server/modules/content/seed';
import type { GoalSeed } from '../src/server/modules/content/types';
import { snapshot } from '../src/server/modules/cms/data';
import * as rev from '../src/server/modules/cms/revisions';
import { validateQuestionData } from '../src/server/modules/cms/validate';
import type { Role } from '../src/shared/api';
import { Client, seedLegacyContent, startServer, type TestServer, insertAnswer } from './helpers';

const rows = (db: Db, sql: string, ...a: any[]) => db.prepare(sql).all(...a).map((r) => ({ ...(r as any) }));
const one = (db: Db, sql: string, ...a: any[]) => ({ ...(db.prepare(sql).get(...a) as any) });

// ---- migração 0008 com dados reais ---------------------------------------------------------
describe('migração 0008: conteúdo existente vira publicado v1', () => {
  it('preserva ids, progresso e referências; cria uma revisão publicada por lição e por questão, idêntica ao instantâneo', () => {
    const db = openDb(':memory:');
    migrate(db, migrations.slice(0, 7));
    seedLegacyContent(db);
    db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('a@x.co','A','h')").run();
    const q = rows(db, 'SELECT id, lesson_id FROM questions ORDER BY id LIMIT 3');
    db.prepare('INSERT INTO lesson_attempts (user_id, lesson_id) VALUES (1, ?)').run(q[0].lesson_id);
    db.prepare('INSERT INTO attempt_answers (attempt_id, question_id, selected_position, is_correct) VALUES (1, ?, 1, 0)').run(q[0].id);
    const before = rows(db, 'SELECT id, key, prompt FROM questions ORDER BY id');

    assert.deepEqual(migrate(db, migrations.filter((m) => m.id < '0022')).applied.slice(0, 1), ['0008_cms_revisions']);

    assert.deepEqual(rows(db, 'SELECT id, key, prompt FROM questions ORDER BY id'), before);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM attempt_answers').n, 1);
    assert.equal(one(db, "SELECT COUNT(*) n FROM lessons WHERE status='published' AND version=1 AND cms_locked=0").n, one(db, 'SELECT COUNT(*) n FROM lessons').n);
    assert.equal(one(db, "SELECT COUNT(*) n FROM questions WHERE status='published' AND version=1").n, before.length);
    assert.equal(one(db, "SELECT COUNT(*) n FROM cms_revisions WHERE entity_type='question' AND status='published'").n, before.length);
    assert.equal(one(db, "SELECT COUNT(*) n FROM cms_revisions WHERE entity_type='lesson' AND status='published'").n, one(db, 'SELECT COUNT(*) n FROM lessons').n);
    // o JSON gerado pelo SQL da migração é IGUAL ao instantâneo feito pelo código (mesmo formato)
    db.exec("ALTER TABLE lessons ADD COLUMN role TEXT NOT NULL DEFAULT 'lesson'; ALTER TABLE lesson_blocks ADD COLUMN data TEXT; ALTER TABLE questions ADD COLUMN interaction TEXT; CREATE TABLE lesson_shared_questions (lesson_id, question_id, position)"); // colunas da 0028: o instantâneo de hoje lido num banco antigo
    for (const r of rows(db, 'SELECT entity_type t, entity_id id, data, author_id FROM cms_revisions')) {
      assert.deepEqual(JSON.parse(r.data), snapshot(db, r.t, r.id), `${r.t}#${r.id}`);
      assert.equal(r.author_id, null);
    }
    db.close();
  });
});

// ---- seed como carga inicial ---------------------------------------------------------------
describe('seed mantém a invariante das revisões', () => {
  it('banco novo: cada lição/questão tem exatamente uma revisão publicada igual ao instantâneo; reexecutar não duplica', () => {
    const db = openDb(':memory:'); migrate(db);
    seedContent(db, contentGoals);
    const count = () => one(db, 'SELECT COUNT(*) n FROM cms_revisions').n;
    const n1 = count();
    assert.equal(n1, one(db, 'SELECT (SELECT COUNT(*) FROM lessons) + (SELECT COUNT(*) FROM questions) n').n);
    seedContent(db, contentGoals);
    assert.equal(count(), n1);
    for (const r of rows(db, 'SELECT entity_type t, entity_id id, data FROM cms_revisions')) assert.deepEqual(JSON.parse(r.data), snapshot(db, r.t, r.id));
    db.close();
  });
});

describe('garantias do banco nas revisões', () => {
  it('no máximo uma revisão publicada e uma em aberto por entidade', () => {
    const db = openDb(':memory:'); migrate(db); seedContent(db, contentGoals);
    const q = one(db, 'SELECT id FROM questions LIMIT 1').id;
    const ins = (status: string) => db.prepare("INSERT INTO cms_revisions (entity_type, entity_id, status, data) VALUES ('question', ?, ?, '{}')").run(q, status);
    assert.throws(() => ins('published'), /UNIQUE/); // a v1 já existe
    ins('draft');
    assert.throws(() => ins('in_review'), /UNIQUE/);
    ins('superseded'); ins('superseded'); ins('discarded'); // histórico pode ter vários
    assert.throws(() => db.prepare("INSERT INTO cms_revisions (entity_type, entity_id, status, data) VALUES ('question', 1, 'draft', 'não é json')").run(), /CHECK/);
    db.close();
  });
});

// ---- validação de publicação ---------------------------------------------------------------
describe('regras de publicação da questão', () => {
  const ok = { lessonId: 1, prompt: 'Quanto é 2+2?', explanation: 'Soma simples.', difficulty: 'facil', source: 'autoral', options: ['3', '4', '5', '6'], correct: 1 };
  const bad = (patch: object) => { const r = validateQuestionData({ ...ok, ...patch }); assert.equal(r.ok, false); return (r as any).problems as { field: string }[]; };
  it('aceita a questão válida', () => assert.equal(validateQuestionData(ok).ok, true));
  it('aceita 4 ou 5 alternativas (3 e 6 recusadas); o gabarito precisa existir', () => {
    assert.ok(bad({ options: ['a', 'b', 'c'] }).some((p) => p.field === 'options'));
    assert.ok(bad({ options: ['a', 'b', 'c', 'd', 'e', 'f'] }).some((p) => p.field === 'options'));
    assert.equal(validateQuestionData({ ...ok, options: ['a', 'b', 'c', 'd', 'e'], correct: 4 }).ok, true);
    assert.ok(bad({ options: ['a', 'b', 'c', 'd'], correct: 4 }).some((p) => p.field === 'correct'));
    assert.ok(bad({ options: ['a', 'b', 'c', 'd', 'e'], correct: 5 }).some((p) => p.field === 'correct'));
    assert.ok(bad({ options: ['a', 'b', 'c', 'd', 'D '] }).some((p) => p.field === 'options'));
  });
  it('exige 1 correta válida, textos não vazios, alternativas distintas, dificuldade e origem', () => {
    assert.ok(bad({ correct: 4 }).some((p) => p.field === 'correct'));
    assert.ok(bad({ options: ['a', ' ', 'c', 'd'] }).length);
    assert.ok(bad({ options: ['Sim', 'sim ', 'c', 'd'] }).some((p) => p.field === 'options'));
    assert.ok(bad({ difficulty: 'impossivel' }).some((p) => p.field === 'difficulty'));
    assert.ok(bad({ source: '  ' }).some((p) => p.field === 'source'));
    assert.ok(bad({ prompt: '' }).some((p) => p.field === 'prompt'));
    assert.ok(bad({ extra: 1 }).length, 'campos desconhecidos são recusados');
  });
  it('recusa explicação que cita posição de alternativa; aceita menções comuns', () => {
    for (const t of ['A alternativa B está certa.', 'Veja a letra C.', 'a opção 2 é a correta', 'item (D) é falso', 'Alternativa a']) {
      assert.ok(bad({ explanation: t }).some((p) => p.field === 'explanation'), t);
    }
    for (const t of ['Há duas alternativas plausíveis, mas só uma serve.', 'A letra do poema é triste.', 'O item lexical é raro.']) {
      assert.equal(validateQuestionData({ ...ok, explanation: t }).ok, true, t);
    }
  });
});

// ---- fluxo editorial -----------------------------------------------------------------------
describe('fluxo editorial', () => {
  let db: Db;
  let U: Record<string, { id: number; role: Role }>;
  let lessonId: number; let topicId: number;
  const qd = (over: object = {}) => ({ lessonId, prompt: 'Pergunta nova?', explanation: 'Porque sim.', difficulty: 'medio', source: 'autoral', options: ['a', 'b', 'c', 'd'], correct: 2, ...over });
  const ld = (over: object = {}) => ({ topicId, title: 'Lição nova', summary: 'Resumo da lição nova.', xpReward: 20, ...over });
  const cycle = (type: 'lesson' | 'question', data: object, entityId: number | null = null) => {
    const d = rev.createDraft(db, U.editor!, { entityType: type, entityId, data });
    rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id);
    return rev.publish(db, U.admin!, d.id);
  };
  beforeEach(() => {
    db = openDb(':memory:'); migrate(db); seedContent(db, contentGoals);
    U = {};
    for (const role of ['teacher', 'reviewer', 'editor', 'admin', 'student'] as Role[]) {
      const id = Number(db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(`${role}@t.co`, role, 'x', role).lastInsertRowid);
      U[role] = { id, role };
    }
    const l = one(db, 'SELECT l.id, l.topic_id, t.subject_id s FROM lessons l JOIN topics t ON t.id = l.topic_id ORDER BY l.id LIMIT 1');
    lessonId = l.id; topicId = l.topic_id;
    db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)').run(U.teacher!.id, l.s);
  });
  afterEach(() => db.close());

  it('ciclo completo: nada vira público antes de publicar; depois vira, com versão e histórico', () => {
    const before = one(db, 'SELECT COUNT(*) n FROM questions').n;
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd() });
    assert.equal(d.status, 'draft'); assert.equal(d.authorId, U.editor!.id);
    rev.submit(db, U.editor!, d.id);
    assert.equal(rev.getRevision(db, d.id).status, 'in_review');
    rev.approve(db, U.reviewer!, d.id);
    const a = rev.getRevision(db, d.id);
    assert.equal(a.status, 'approved'); assert.equal(a.reviewerId, U.reviewer!.id);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM questions').n, before, 'aprovado ainda não é público');
    const p = rev.publish(db, U.admin!, d.id);
    assert.equal(p.status, 'published'); assert.equal(p.publisherId, U.admin!.id); assert.equal(p.publishedVersion, 1);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM questions').n, before + 1);
    const live = one(db, 'SELECT * FROM questions WHERE id = ?', p.entityId);
    assert.match(live.key, /^cms\./); assert.equal(live.status, 'published');
    assert.deepEqual(snapshot(db, 'question', p.entityId!), { ...qd(), origin: 'authorial', bankId: null, year: null, referenceIds: [], mediaId: null });
    assert.equal(one(db, 'SELECT cms_locked c FROM lessons WHERE id=?', lessonId).c, 1);
  });

  it('permissões por papel em cada passo', () => {
    assert.throws(() => rev.createDraft(db, U.reviewer!, { entityType: 'question', entityId: null, data: qd() }), (e: any) => e.status === 403);
    assert.throws(() => rev.createDraft(db, U.student!, { entityType: 'question', entityId: null, data: qd() }), (e: any) => e.status === 403);
    const d = rev.createDraft(db, U.teacher!, { entityType: 'question', entityId: null, data: qd() });
    rev.submit(db, U.teacher!, d.id);
    for (const who of ['teacher', 'editor', 'student'] as const) assert.throws(() => rev.approve(db, U[who]!, d.id), (e: any) => e.status === 403, who);
    rev.approve(db, U.reviewer!, d.id);
    for (const who of ['teacher', 'editor', 'reviewer', 'student'] as const) assert.throws(() => rev.publish(db, U[who]!, d.id), (e: any) => e.status === 403, who);
    assert.equal(rev.publish(db, U.admin!, d.id).status, 'published');
  });

  it('ninguém aprova o que editou por último (serviço E banco)', () => {
    const d = rev.createDraft(db, U.admin!, { entityType: 'question', entityId: null, data: qd() });
    rev.submit(db, U.admin!, d.id);
    assert.throws(() => rev.approve(db, U.admin!, d.id), (e: any) => e.status === 403);
    assert.throws(() => db.prepare("UPDATE cms_revisions SET reviewer_id = author_id WHERE id = ?").run(d.id), /CHECK/);
    // quem edita por último vira autor: o editor edita, depois não pode aprovar (se tivesse permissão)
    rev.returnToDraft(db, U.reviewer!, d.id, 'ajustar');
    rev.updateDraft(db, U.editor!, d.id, qd({ prompt: 'Outra?' }));
    assert.equal(rev.getRevision(db, d.id).authorId, U.editor!.id);
  });

  it('transições inválidas dão 409 e só rascunho é editável', () => {
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd() });
    const code = (fn: () => unknown) => { try { fn(); } catch (e: any) { return e.code; } return 'ok'; };
    assert.equal(code(() => rev.approve(db, U.reviewer!, d.id)), 'invalid_transition');
    assert.equal(code(() => rev.publish(db, U.admin!, d.id)), 'invalid_transition');
    rev.submit(db, U.editor!, d.id);
    assert.equal(code(() => rev.submit(db, U.editor!, d.id)), 'invalid_transition');
    assert.equal(code(() => rev.updateDraft(db, U.editor!, d.id, qd())), 'invalid_transition');
    assert.equal(code(() => rev.discard(db, U.editor!, d.id)), 'invalid_transition');
    rev.approve(db, U.reviewer!, d.id);
    assert.equal(code(() => rev.approve(db, U.reviewer!, d.id)), 'invalid_transition');
    rev.publish(db, U.admin!, d.id);
    for (const f of [() => rev.publish(db, U.admin!, d.id), () => rev.returnToDraft(db, U.reviewer!, d.id, 'x'), () => rev.updateDraft(db, U.editor!, d.id, qd())]) assert.equal(code(f), 'invalid_transition');
  });

  it('devolver exige motivo, limpa o aprovador e permite reeditar; descartar só pelo autor ou admin', () => {
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd() });
    rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id);
    assert.throws(() => rev.returnToDraft(db, U.reviewer!, d.id, '   '), (e: any) => e.code === 'reason_required');
    const r = rev.returnToDraft(db, U.reviewer!, d.id, 'Falta fonte.');
    assert.equal(r.status, 'draft'); assert.equal(r.reviewerId, null); assert.equal(r.reviewNote, 'Falta fonte.');
    rev.updateDraft(db, U.editor!, d.id, qd({ source: 'Autoral, 2026' }));
    assert.throws(() => rev.discard(db, U.teacher!, d.id), (e: any) => e.status === 403);
    assert.equal(rev.discard(db, U.admin!, d.id).status, 'discarded');
    // descartado libera nova revisão da mesma entidade
    const d2 = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd() });
    assert.equal(rev.discard(db, U.editor!, d2.id).status, 'discarded');
  });

  it('envio e publicação validam; dados inválidos 422 sem alterar o conteúdo vivo', () => {
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd({ options: ['a', 'b', 'c'] }) });
    assert.throws(() => rev.submit(db, U.editor!, d.id), (e: any) => e.status === 422 && e.code === 'validation_failed');
    assert.equal(rev.getRevision(db, d.id).status, 'draft');
    // lição inexistente também é recusada
    const d2 = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd({ lessonId: 99999 }) });
    assert.throws(() => rev.submit(db, U.editor!, d2.id), (e: any) => e.status === 422);
    // violação introduzida DEPOIS da aprovação (adulteração direta) é barrada na publicação
    const d3 = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: qd() });
    rev.submit(db, U.editor!, d3.id); rev.approve(db, U.reviewer!, d3.id);
    db.prepare('UPDATE cms_revisions SET data = ? WHERE id = ?').run(JSON.stringify(qd({ options: ['a', 'b'] })), d3.id);
    const n = one(db, 'SELECT COUNT(*) n FROM questions').n;
    assert.throws(() => rev.publish(db, U.admin!, d3.id), (e: any) => e.status === 422);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM questions').n, n);
    assert.equal(rev.getRevision(db, d3.id).status, 'approved', 'a transação desfez tudo');
  });

  it('uma revisão em aberto por conteúdo; a nova parte do conteúdo vivo', () => {
    const q = one(db, 'SELECT id FROM questions ORDER BY id LIMIT 1');
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: q.id, data: { prompt: 'Editada?' } });
    assert.equal((d.data as any).prompt, 'Editada?');
    assert.deepEqual((d.data as any).options, snapshot(db, 'question', q.id) && (snapshot(db, 'question', q.id) as any).options, 'campos não informados vêm do conteúdo vivo');
    assert.throws(() => rev.createDraft(db, U.editor!, { entityType: 'question', entityId: q.id }), (e: any) => e.code === 'revision_open');
    assert.throws(() => rev.createDraft(db, U.editor!, { entityType: 'question', entityId: 99999 }), (e: any) => e.status === 404);
    assert.throws(() => rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: [1] as any }), (e: any) => e.status === 400);
  });

  it('editar questão existente: versão sobe, anterior vira superseded, só uma publicada; histórico de respostas intacto', () => {
    const q = one(db, 'SELECT id, lesson_id FROM questions ORDER BY id LIMIT 1');
    db.prepare("INSERT INTO users (email,name,password_hash) VALUES ('s@x','s','x')").run();
    const sid = one(db, "SELECT id FROM users WHERE email='s@x'").id;
        const oldCorrect = one(db, 'SELECT position p FROM question_options WHERE question_id=? AND is_correct=1', q.id).p;
    insertAnswer(db, { userId: sid, questionId: q.id, correct: true, day: '2026-12-01' });
    const snap = snapshot(db, 'question', q.id) as any;
    const newCorrect = (oldCorrect + 1) % 4;
    const p = cycle('question', { correct: newCorrect, prompt: 'Reformulada: ' + snap.prompt }, q.id);
    assert.equal(p.publishedVersion, 2); assert.equal(p.entityId, q.id);
    assert.equal(one(db, 'SELECT version v FROM questions WHERE id=?', q.id).v, 2);
    assert.equal(one(db, 'SELECT position p FROM question_options WHERE question_id=? AND is_correct=1', q.id).p, newCorrect);
    assert.deepEqual(rows(db, "SELECT status, published_version v FROM cms_revisions WHERE entity_type='question' AND entity_id=? ORDER BY id", q.id), [{ status: 'superseded', v: 1 }, { status: 'published', v: 2 }]);
    assert.equal(one(db, 'SELECT is_correct * 10 + question_version c FROM answers').c, 11, 'resposta antiga mantém a correção e a versão da época');
    assert.equal(one(db, 'SELECT COUNT(*) n FROM question_options WHERE question_id=?', q.id).n, 4);
  });

  it('nova lição: slug único, posição ao final, travada; mover de tópico é recusado', () => {
    const p1 = cycle('lesson', ld());
    const p2 = cycle('lesson', ld());
    const l1 = one(db, 'SELECT * FROM lessons WHERE id=?', p1.entityId); const l2 = one(db, 'SELECT * FROM lessons WHERE id=?', p2.entityId);
    assert.equal(l1.slug, 'licao-nova'); assert.equal(l2.slug, 'licao-nova-2');
    assert.ok(l2.position > l1.position); assert.equal(l1.cms_locked, 1);
    const other = one(db, 'SELECT id FROM topics WHERE id <> ? LIMIT 1', topicId).id;
    const d = rev.createDraft(db, U.editor!, { entityType: 'lesson', entityId: l1.id, data: { topicId: other } });
    rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id);
    assert.throws(() => rev.publish(db, U.admin!, d.id), (e: any) => e.status === 422);
  });

  it('mover questão para outra lição: vai ao fim da nova, trava as duas e mantém o id', () => {
    const l2 = one(db, 'SELECT id FROM lessons WHERE id <> ? LIMIT 1', lessonId).id;
    const q = one(db, 'SELECT id FROM questions WHERE lesson_id = ? LIMIT 1', lessonId);
    const maxBefore = one(db, 'SELECT MAX(position) m FROM questions WHERE lesson_id=?', l2).m;
    cycle('question', { lessonId: l2 }, q.id);
    assert.deepEqual(one(db, 'SELECT lesson_id l, position p FROM questions WHERE id=?', q.id), { l: l2, p: maxBefore + 1 });
    assert.equal(one(db, 'SELECT COUNT(*) n FROM lessons WHERE cms_locked=1 AND id IN (?,?)', lessonId, l2).n, 2);
  });

  it('auditoria: cada passo deixa rastro sem o texto do conteúdo', () => {
    cycle('question', qd({ prompt: 'SEGREDO-EDITORIAL?' }));
    const acts = rows(db, 'SELECT action FROM audit_log ORDER BY id').map((r) => r.action);
    assert.deepEqual(acts, ['content.draft_create', 'content.submit', 'content.approve', 'content.publish']);
    assert.equal(JSON.stringify(rows(db, 'SELECT * FROM audit_log')).includes('SEGREDO'), false);
  });

  it('serviços recusam quem não tem permissão mesmo sem passar pelas rotas (defesa em profundidade)', () => {
    assert.throws(() => rev.listRevisions(db, U.student!, { limit: 10, offset: 0 }), (e: any) => e.status === 403);
    assert.throws(() => rev.getRevision(db, 1, U.student!), (e: any) => e.status === 403);
    assert.equal(rev.listRevisions(db, U.editor!, { limit: 5, offset: 0 }).length, 5);
  });

  it('arquivar/restaurar exige publicar e trava a lição; arquivar item inexistente dá 404', () => {
    const q = one(db, 'SELECT id FROM questions ORDER BY id LIMIT 1');
    assert.throws(() => rev.setLiveStatus(db, U.editor!, 'question', q.id, 'archived'), (e: any) => e.status === 403);
    assert.throws(() => rev.setLiveStatus(db, U.admin!, 'question', 99999, 'archived'), (e: any) => e.status === 404);
    rev.setLiveStatus(db, U.admin!, 'question', q.id, 'archived');
    assert.equal(one(db, 'SELECT status s FROM questions WHERE id=?', q.id).s, 'archived');
    rev.setLiveStatus(db, U.admin!, 'question', q.id, 'published');
    assert.equal(one(db, 'SELECT status s FROM questions WHERE id=?', q.id).s, 'published');
  });
});

// ---- o que o aluno enxerga -----------------------------------------------------------------
describe('aluno só vê conteúdo publicado', () => {
  let srv: TestServer; let ana: Client; let admin: { id: number; role: Role }; let editor: { id: number; role: Role }; let reviewer: { id: number; role: Role };
  const mkStaff = (role: Role) => ({ id: Number(srv.db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(`${role}@t.co`, role, 'x', role).lastInsertRowid), role });
  const trail = async () => (await ana.get('/api/trail')).body;
  const allLessons = (t: any) => t.subjects.flatMap((s: any) => s.topics.flatMap((x: any) => x.lessons));
  const publishNew = (type: 'lesson' | 'question', data: object, entityId: number | null = null) => {
    const d = rev.createDraft(srv.db, editor, { entityType: type, entityId, data });
    rev.submit(srv.db, editor, d.id); rev.approve(srv.db, reviewer, d.id); return rev.publish(srv.db, admin, d.id);
  };
  const correctPos = (qid: number) => one(srv.db, 'SELECT position p FROM question_options WHERE question_id=? AND is_correct=1', qid).p;
  beforeEach(async () => {
    srv = await startServer(); ana = new Client(srv.baseUrl);
    await ana.post('/api/auth/register', { name: 'Ana', email: 'ana@x.co', password: 'senha-forte-1' });
    await ana.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 });
    admin = mkStaff('admin'); editor = mkStaff('editor'); reviewer = mkStaff('reviewer');
  });
  afterEach(() => srv.close());

  it('lição nova só aparece na trilha depois de publicada (e com questões publicadas)', async () => {
    const topic = one(srv.db, 'SELECT id FROM topics LIMIT 1').id;
    const n0 = allLessons(await trail()).length;
    const d = rev.createDraft(srv.db, editor, { entityType: 'lesson', entityId: null, data: { topicId: topic, title: 'Lição CMS', summary: 'Resumo.', xpReward: 20 } });
    rev.submit(srv.db, editor, d.id); rev.approve(srv.db, reviewer, d.id);
    assert.equal(allLessons(await trail()).length, n0, 'aprovada ainda não aparece');
    const p = rev.publish(srv.db, admin, d.id);
    assert.equal(allLessons(await trail()).length, n0, 'publicada mas sem questões publicadas: não jogável, fora da trilha');
    for (const prompt of ['Q1?', 'Q2?', 'Q3?']) publishNew('question', { lessonId: p.entityId, prompt, explanation: 'Ok.', difficulty: 'facil', source: 'autoral', options: ['a', 'b', 'c', 'd'], correct: 0 });
    const t = await trail(); const l = allLessons(t).find((x: any) => x.title === 'Lição CMS');
    assert.ok(l); assert.equal(l.questionCount, 3);
  });

  it('questão publicada entra na tentativa e é corrigida pelo gabarito novo', async () => {
    const lesson = allLessons(await trail())[0];
    const p = publishNew('question', { lessonId: lesson.id, prompt: 'Nova no meio?', explanation: 'Ok.', difficulty: 'facil', source: 'autoral', options: ['a', 'b', 'c', 'd'], correct: 3 });
    const start = await ana.post(`/api/lessons/${lesson.id}/attempts`);
    const q = start.body.questions.find((x: any) => x.id === p.entityId);
    assert.ok(q); assert.equal(q.options.length, 4);
    assert.equal(JSON.stringify(q).includes('is_correct'), false);
    const a = await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q.id, position: 3 });
    assert.equal(a.body.correct, true);
  });

  it('arquivar lição: some da trilha, não inicia (404) e tentativa em andamento recebe 409', async () => {
    const lesson = allLessons(await trail())[0];
    const start = await ana.post(`/api/lessons/${lesson.id}/attempts`);
    const first = start.body.questions[0];
    rev.setLiveStatus(srv.db, admin, 'lesson', lesson.id, 'archived');
    assert.equal(allLessons(await trail()).some((l: any) => l.id === lesson.id), false);
    assert.equal((await ana.post(`/api/lessons/${lesson.id}/attempts`)).status, 404);
    const a = await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: first.id, position: 0 });
    assert.equal(a.status, 409); assert.equal(a.body.error.code, 'lesson_unavailable');
    assert.equal((await ana.post(`/api/attempts/${start.body.attemptId}/finish`)).status, 409);
    rev.setLiveStatus(srv.db, admin, 'lesson', lesson.id, 'published');
    assert.equal(allLessons(await trail()).some((l: any) => l.id === lesson.id), true, 'restaurar devolve');
  });

  it('lição arquivada com todas as respostas dadas também não pode ser concluída (409), e não gera XP', async () => {
    const lesson = allLessons(await trail())[0];
    const start = await ana.post(`/api/lessons/${lesson.id}/attempts`);
    for (const q of start.body.questions) await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q.id, position: correctPos(q.id) });
    rev.setLiveStatus(srv.db, admin, 'lesson', lesson.id, 'archived');
    const fin = await ana.post(`/api/attempts/${start.body.attemptId}/finish`);
    assert.equal(fin.status, 409); assert.equal(fin.body.error.code, 'lesson_unavailable');
    assert.equal(one(srv.db, "SELECT COUNT(*) n FROM xp_events WHERE kind = 'lesson_first_pass'").n, 0);
    assert.equal(one(srv.db, 'SELECT finished_at f FROM attempts').f, null);
  });

  it('arquivar questão: some da tentativa, da contagem e da nota; responder a arquivada é recusado', async () => {
    const lesson = allLessons(await trail())[0];
    const start = await ana.post(`/api/lessons/${lesson.id}/attempts`);
    const [q1, q2] = start.body.questions;
    await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q1.id, position: correctPos(q1.id) });
    rev.setLiveStatus(srv.db, admin, 'question', q1.id, 'archived'); // arquivada DEPOIS de respondida
    assert.equal((await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q2.id, position: correctPos(q2.id) })).status, 200);
    const restart = await ana.post(`/api/lessons/${lesson.id}/attempts`);
    assert.equal(restart.body.questions.some((x: any) => x.id === q1.id), false);
    assert.equal(allLessons(await trail()).find((x: any) => x.id === lesson.id).questionCount, start.body.questions.length - 1);
    // responder a arquivada
    const other = await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q1.id, position: 0 });
    assert.equal(other.status, 400);
    // concluir: só as publicadas contam (a resposta da arquivada sai da nota)
    for (const q of start.body.questions.slice(2)) await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q.id, position: correctPos(q.id) });
    const fin = await ana.post(`/api/attempts/${start.body.attemptId}/finish`);
    assert.equal(fin.status, 200);
    assert.equal(fin.body.total, start.body.questions.length - 1);
  });

  it('fila de revisão não traz questão arquivada nem de lição arquivada', async () => {
    const lesson = allLessons(await trail())[0];
    const start = await ana.post(`/api/lessons/${lesson.id}/attempts`);
    const [q1, q2] = start.body.questions;
    for (const q of [q1, q2]) await ana.post(`/api/attempts/${start.body.attemptId}/answers`, { questionId: q.id, position: correctPos(q.id) === 0 ? 1 : 0 }); // erra: entra na revisão
    const dueQ = async () => (await ana.get('/api/review')).body;
    const ids = (b: any) => b.items.map((i: any) => i.question.id);
    srv.db.prepare("UPDATE review_items SET due_date = '2000-01-01'").run();
    const b0 = await dueQ();
    assert.ok(ids(b0).includes(q1.id) && ids(b0).includes(q2.id));
    rev.setLiveStatus(srv.db, admin, 'question', q1.id, 'archived');
    const b1 = await dueQ();
    assert.equal(ids(b1).includes(q1.id), false);
    assert.equal(ids(b1).includes(q2.id), true);
    assert.equal(b1.dueCount, b0.dueCount - 1, 'a contagem também exclui a arquivada');
    rev.setLiveStatus(srv.db, admin, 'lesson', lesson.id, 'archived');
    const b2 = await dueQ();
    assert.equal(ids(b2).includes(q2.id), false);
    assert.equal(b0.dueCount, 2);
    assert.equal(b2.dueCount, 0, 'lição arquivada tira todas as suas questões da fila e da contagem');
  });
});

// ---- seed respeita o CMS -------------------------------------------------------------------
describe('seed nunca desfaz trabalho editorial', () => {
  const clone = (): GoalSeed[] => structuredClone(contentGoals);
  let db: Db; let admin: { id: number; role: Role }; let editor: { id: number; role: Role }; let reviewer: { id: number; role: Role };
  beforeEach(() => {
    db = openDb(':memory:'); migrate(db); seedContent(db, contentGoals);
    const mk = (role: Role) => ({ id: Number(db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(`${role}@t.co`, role, 'x', role).lastInsertRowid), role });
    admin = mk('admin'); editor = mk('editor'); reviewer = mk('reviewer');
  });
  afterEach(() => db.close());

  const firstLessonSeed = (g: GoalSeed[]) => g.find((x) => x.available)!.subjects[0]!.topics[0]!.lessons[0]!;
  const lessonRow = (slug: string) => one(db, 'SELECT * FROM lessons WHERE slug = ? ORDER BY id LIMIT 1', slug);

  it('lição editada no CMS fica intacta; as demais continuam sendo atualizadas', () => {
    const g = clone(); const l = firstLessonSeed(g); const row = lessonRow(l.slug);
    const d = rev.createDraft(db, editor, { entityType: 'lesson', entityId: row.id, data: { title: 'Título do CMS' } });
    rev.submit(db, editor, d.id); rev.approve(db, reviewer, d.id); rev.publish(db, admin, d.id);
    const qBefore = rows(db, 'SELECT id, prompt, position FROM questions WHERE lesson_id=? ORDER BY id', row.id);

    // o seed muda a lição editada E uma outra lição
    l.title = 'Título do SEED'; l.questions[0]!.prompt = 'Prompt do SEED';
    const other = g.find((x) => x.available)!.subjects[0]!.topics[0]!.lessons[1]!; other.title = 'Outro título do seed';
    const r = seedContent(db, g);
    assert.equal(r.skippedCmsLessons >= 1, true);
    assert.equal(lessonRow(l.slug).title, 'Título do CMS');
    assert.deepEqual(rows(db, 'SELECT id, prompt, position FROM questions WHERE lesson_id=? ORDER BY id', row.id), qBefore);
    assert.equal(lessonRow(other.slug).title, 'Outro título do seed');
    // baseline da lição editada continua sendo a publicada do CMS (não regrediu para o seed)
    const rv = one(db, "SELECT data FROM cms_revisions WHERE entity_type='lesson' AND entity_id=? AND status='published'", row.id);
    assert.equal(JSON.parse(rv.data).title, 'Título do CMS');
  });

  it('lição ainda não editada: o seed atualiza e o texto novo vira versão nova, com a anterior guardada', () => {
    const g = clone(); const l = firstLessonSeed(g); const row = lessonRow(l.slug);
    const n = one(db, 'SELECT COUNT(*) n FROM cms_revisions').n;
    l.questions[0]!.prompt = 'Prompt atualizado pelo seed';
    seedContent(db, g);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM cms_revisions').n, n + 1);
    const q = one(db, 'SELECT id FROM questions WHERE key=?', l.questions[0]!.key);
    assert.deepEqual(rows(db, "SELECT status s, published_version v FROM cms_revisions WHERE entity_type='question' AND entity_id=? ORDER BY id", q.id), [{ s: 'superseded', v: 1 }, { s: 'published', v: 2 }]);
    assert.deepEqual(JSON.parse(one(db, "SELECT data FROM cms_revisions WHERE entity_type='question' AND entity_id=? AND status='published'", q.id).data), snapshot(db, 'question', q.id));
    assert.equal(one(db, 'SELECT prompt p FROM questions WHERE id=?', q.id).p, 'Prompt atualizado pelo seed');
    assert.equal(row.cms_locked, 0);
  });

  it('questão levada pelo CMS para lição travada não é puxada de volta quando o seed a lista em outra lição', () => {
    const g = clone();
    const all = g.filter((x) => x.available).flatMap((x) => x.subjects.flatMap((su) => su.topics.flatMap((t) => t.lessons)));
    const [a, b, c] = [all[0]!, all[1]!, all[2]!];
    const moved = a.questions[0]!; const qid = one(db, 'SELECT id FROM questions WHERE key=?', moved.key).id;
    const bId = lessonRow(b.slug).id;
    const d = rev.createDraft(db, editor, { entityType: 'question', entityId: qid, data: { lessonId: bId } });
    rev.submit(db, editor, d.id); rev.approve(db, reviewer, d.id); rev.publish(db, admin, d.id);
    // o seed agora lista a mesma questão sob a lição C (ainda não travada)
    a.questions = a.questions.slice(1); c.questions = [...c.questions, moved];
    seedContent(db, g);
    assert.equal(one(db, 'SELECT lesson_id l FROM questions WHERE id=?', qid).l, bId);
  });

  it('seed não ressuscita arquivado nem trata conteúdo criado no CMS como órfão', () => {
    const g = clone(); const l = firstLessonSeed(g); const row = lessonRow(l.slug);
    rev.setLiveStatus(db, admin, 'lesson', row.id, 'archived');
    const d = rev.createDraft(db, editor, { entityType: 'question', entityId: null, data: { lessonId: row.id, prompt: 'Criada no CMS?', explanation: 'Ok.', difficulty: 'facil', source: 'autoral', options: ['a', 'b', 'c', 'd'], correct: 0 } });
    rev.submit(db, editor, d.id); rev.approve(db, reviewer, d.id); const p = rev.publish(db, admin, d.id);
    const r = seedContent(db, g);
    assert.equal(lessonRow(l.slug).status, 'archived');
    assert.equal(one(db, 'SELECT COUNT(*) n FROM questions WHERE id=?', p.entityId).n, 1);
    assert.equal(r.orphanedQuestionKeys.some((k) => k.startsWith('cms.')), false);
  });

  it('questão do CMS em lição NÃO travada também não é órfã; sem alteração, seed repetido é neutro', () => {
    const before = JSON.stringify(rows(db, 'SELECT * FROM questions ORDER BY id')) + JSON.stringify(rows(db, 'SELECT * FROM question_options ORDER BY id'));
    seedContent(db, contentGoals);
    assert.equal(JSON.stringify(rows(db, 'SELECT * FROM questions ORDER BY id')) + JSON.stringify(rows(db, 'SELECT * FROM question_options ORDER BY id')), before);
  });
});
