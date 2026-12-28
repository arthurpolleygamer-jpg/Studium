import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb, type Db } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { goals as contentGoals } from '../src/server/modules/content/enem';
import { seedContent } from '../src/server/modules/content/seed';
import { snapshot } from '../src/server/modules/cms/data';
import { getMedia, mediaVisibleToStudents, sniffMime, storeMedia } from '../src/server/modules/cms/media';
import * as rev from '../src/server/modules/cms/revisions';
import * as tax from '../src/server/modules/cms/taxonomy';
import { setLegalInfo } from '../src/server/modules/cms/legal';
import { validateLessonData, validateQuestionData } from '../src/server/modules/cms/validate';
import type { Role } from '../src/shared/api';
import { seedLegacyContent } from './helpers';

const rows = (db: Db, sql: string, ...a: any[]) => db.prepare(sql).all(...a).map((r) => ({ ...(r as any) }));
const one = (db: Db, sql: string, ...a: any[]) => ({ ...(db.prepare(sql).get(...a) as any) });
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 9, 9, 9, 9, 0x57, 0x45, 0x42, 0x50, 1]);

describe('migração 0009 com dados reais', () => {
  it('conteúdo existente vira autoral do banco STUDIUM, sem perder nada, e as cópias v1 acompanham', () => {
    const db = openDb(':memory:');
    migrate(db, migrations.slice(0, 8));
    seedLegacyContent(db);
    const n = one(db, 'SELECT COUNT(*) n FROM questions').n;
    assert.deepEqual(migrate(db, migrations.filter((m) => m.id < '0022')).applied.slice(0, 1), ['0009_cms_taxonomy_media']);
    assert.equal(one(db, "SELECT COUNT(*) n FROM questions WHERE origin='authorial' AND year IS NULL AND bank_id = (SELECT id FROM question_banks WHERE slug='autoral-studium')").n, n);
    assert.deepEqual(rows(db, 'SELECT slug, kind, rights_status FROM question_banks'), [{ slug: 'autoral-studium', kind: 'authorial', rights_status: 'authorial' }]);
    db.close();
  });
  it('JSON da v1 migrada == instantâneo do código (mesmo formato) em banco migrado de verdade', () => {
    const db = openDb(':memory:');
    migrate(db, migrations.slice(0, 7));
    seedLegacyContent(db);
    migrate(db, migrations.filter((m) => m.id < '0022')); // 0008 (cria a v1) + 0009 (acrescenta campos)
    db.exec("ALTER TABLE lessons ADD COLUMN role TEXT NOT NULL DEFAULT 'lesson'; ALTER TABLE lesson_blocks ADD COLUMN data TEXT; ALTER TABLE questions ADD COLUMN interaction TEXT; CREATE TABLE lesson_shared_questions (lesson_id, question_id, position)"); // colunas da 0028: o instantâneo de hoje lido num banco antigo
    const revs = rows(db, "SELECT entity_type t, entity_id id, data FROM cms_revisions WHERE status='published'");
    assert.ok(revs.length > 40);
    for (const r of revs) assert.deepEqual(JSON.parse(r.data), snapshot(db, r.t, r.id), `${r.t}#${r.id}`);
    db.close();
  });
  it('seed em banco novo atribui o banco autoral e mantém a invariante', () => {
    const db = openDb(':memory:'); migrate(db); seedContent(db, contentGoals);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM questions WHERE bank_id IS NULL').n, 0);
    for (const r of rows(db, "SELECT entity_type t, entity_id id, data FROM cms_revisions")) assert.deepEqual(JSON.parse(r.data), snapshot(db, r.t, r.id));
    db.close();
  });
});

describe('imagens', () => {
  let db: Db; let editor: { id: number; role: Role }; let student: { id: number; role: Role };
  beforeEach(() => {
    db = openDb(':memory:'); migrate(db);
    const mk = (role: Role) => ({ id: Number(db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(`${role}@t.co`, role, 'x', role).lastInsertRowid), role });
    editor = mk('editor'); student = mk('student');
  });
  afterEach(() => db.close());
  const code = (fn: () => unknown) => { try { fn(); } catch (e: any) { return e.status; } return 'ok'; };

  it('reconhece PNG/JPEG/WebP pelo conteúdo e recusa o resto (SVG, GIF, HTML, PDF, vazio)', () => {
    assert.equal(sniffMime(PNG), 'image/png'); assert.equal(sniffMime(JPG), 'image/jpeg'); assert.equal(sniffMime(WEBP), 'image/webp');
    const enc = (s: string) => new TextEncoder().encode(s);
    for (const bad of [enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), enc('GIF89a....'), enc('<html><script>'), enc('%PDF-1.7'), new Uint8Array(0), Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])]) {
      assert.equal(sniffMime(bad), null);
    }
  });
  it('o tipo vem do conteúdo, não do que o arquivo diz ser: HTML com cara de PNG é recusado', () => {
    assert.equal(code(() => storeMedia(db, editor, { bytes: new TextEncoder().encode('<script>alert(1)</script>'), alt: 'x' })), 415);
  });
  it('limite de 2 MB, alt obrigatório, permissão exigida', () => {
    const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set(PNG);
    assert.equal(code(() => storeMedia(db, editor, { bytes: big, alt: 'x' })), 413);
    const edge = new Uint8Array(2 * 1024 * 1024); edge.set(PNG);
    assert.equal(code(() => storeMedia(db, editor, { bytes: edge, alt: 'limite' })), 'ok');
    assert.equal(code(() => storeMedia(db, editor, { bytes: PNG, alt: '  ' })), 400);
    assert.equal(code(() => storeMedia(db, editor, { bytes: PNG, alt: 'a'.repeat(201) })), 400);
    assert.equal(code(() => storeMedia(db, student, { bytes: PNG, alt: 'x' })), 403);
    assert.equal(code(() => storeMedia(db, { id: editor.id, role: 'reviewer' }, { bytes: PNG, alt: 'x' })), 403);
  });
  it('guarda bytes íntegros, deduplica por hash e audita sem o conteúdo', () => {
    const a = storeMedia(db, editor, { bytes: PNG, alt: 'primeira' });
    const b = storeMedia(db, editor, { bytes: PNG, alt: 'outra descrição' });
    assert.equal(a.id, b.id); assert.equal(one(db, 'SELECT COUNT(*) n FROM media').n, 1);
    const m = getMedia(db, a.id);
    assert.deepEqual([...m.data], [...PNG]); assert.equal(m.mime, 'image/png'); assert.match(m.sha256, /^[0-9a-f]{64}$/);
    assert.equal(rows(db, "SELECT action FROM audit_log WHERE action='media.upload'").length, 1);
    assert.equal(code(() => getMedia(db, 999)), 404);
  });
  it('o banco recusa tipo e tamanho inválidos mesmo por SQL direto', () => {
    const ins = (mime: string, size: number, alt = 'x') => db.prepare('INSERT INTO media (sha256, mime, size, data, alt) VALUES (?, ?, ?, ?, ?)').run(Math.random().toString(), mime, size, PNG, alt);
    assert.throws(() => ins('image/svg+xml', 10), /CHECK/);
    assert.throws(() => ins('image/png', 2097153), /CHECK/);
    assert.throws(() => ins('image/png', 10, ''), /CHECK/);
  });
});

describe('bancos, direitos e referências', () => {
  let db: Db; let U: Record<string, { id: number; role: Role }>; let lessonId: number;
  beforeEach(() => {
    db = openDb(':memory:'); migrate(db); seedContent(db, contentGoals);
    U = {};
    for (const role of ['teacher', 'reviewer', 'editor', 'admin'] as Role[]) U[role] = { id: Number(db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(`${role}@t.co`, role, 'x', role).lastInsertRowid), role };
    lessonId = one(db, 'SELECT id FROM lessons LIMIT 1').id;
  });
  afterEach(() => db.close());
  const q = (over: object = {}) => ({ lessonId, prompt: 'Pergunta?', explanation: 'Porque sim.', difficulty: 'medio', source: 'Prova X, 2022', options: ['a', 'b', 'c', 'd'], correct: 1, ...over });
  const pub = (data: object) => { const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data }); rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id); return rev.publish(db, U.admin!, d.id); };
  const submitFails = (data: object): { field: string }[] => { const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data }); try { rev.submit(db, U.editor!, d.id); } catch (e: any) { rev.discard(db, U.editor!, d.id); assert.equal(e.status, 422); return e.details ?? e.problems ?? []; } throw new Error('deveria falhar'); };

  it('novo banco oficial nasce NÃO verificado; só admin+ cria e decide direitos, com nota e auditoria', () => {
    assert.throws(() => tax.createBank(db, U.editor!, { slug: 'enem-2022', name: 'ENEM 2022', kind: 'official' }), (e: any) => e.status === 403);
    const b = tax.createBank(db, U.admin!, { slug: 'enem-2022', name: 'ENEM 2022', kind: 'official', institution: 'INEP' });
    assert.equal(b.rightsStatus, 'unverified');
    assert.throws(() => tax.createBank(db, U.admin!, { slug: 'enem-2022', name: 'x', kind: 'official' }), (e: any) => e.status === 409);
    assert.throws(() => tax.createBank(db, U.admin!, { slug: 'Slug Ruim', name: 'x', kind: 'official' }), (e: any) => e.status === 400);
    assert.throws(() => tax.setBankRights(db, U.admin!, b.id, 'cleared', ''), (e: any) => e.code === 'note_required');
    assert.throws(() => tax.setBankRights(db, U.admin!, b.id, 'authorial', 'x'), (e: any) => e.code === 'invalid_rights');
    assert.throws(() => tax.setBankRights(db, U.reviewer!, b.id, 'cleared', 'parecer'), (e: any) => e.status === 403);
    assert.equal(tax.setBankRights(db, U.admin!, b.id, 'cleared', 'Parecer jurídico 123').rightsStatus, 'cleared');
    assert.deepEqual(rows(db, "SELECT action FROM audit_log WHERE action LIKE 'bank.%' ORDER BY id").map((r) => r.action), ['bank.create', 'bank.rights']);
  });

  it('questão oficial: bloqueada sem banco, sem ano, com banco não liberado; liberada só com direitos resolvidos', () => {
    const b = tax.createBank(db, U.admin!, { slug: 'enem-2022', name: 'ENEM 2022', kind: 'official' });
    assert.ok(submitFails(q({ origin: 'official' })).some((p) => p.field === 'bankId'));
    assert.ok(submitFails(q({ origin: 'official', bankId: b.id })).some((p) => p.field === 'year'));
    const blocked = submitFails(q({ origin: 'official', bankId: b.id, year: 2022 }));
    assert.ok(blocked.some((p: any) => /direitos/.test(p.message)));
    tax.setBankRights(db, U.admin!, b.id, 'cleared', 'Parecer');
    const p = pub(q({ origin: 'official', bankId: b.id, year: 2022 }));
    assert.deepEqual(one(db, 'SELECT origin, bank_id, year FROM questions WHERE id=?', p.entityId), { origin: 'official', bank_id: b.id, year: 2022 });
    // direitos revogados DEPOIS da aprovação barram a publicação (revalida)
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: null, data: q({ origin: 'adapted', bankId: b.id, year: 2021 }) });
    rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id);
    tax.setBankRights(db, U.admin!, b.id, 'unverified', 'Parecer revogado');
    assert.throws(() => rev.publish(db, U.admin!, d.id), (e: any) => e.status === 422);
  });

  it('questão autoral não usa banco oficial; banco inexistente é recusado; banco autoral não serve a oficial', () => {
    const off = tax.createBank(db, U.admin!, { slug: 'vest', name: 'Vest', kind: 'official' });
    tax.setBankRights(db, U.admin!, off.id, 'cleared', 'ok');
    assert.ok(submitFails(q({ origin: 'authorial', bankId: off.id })).some((p) => p.field === 'bankId'));
    assert.ok(submitFails(q({ bankId: 9999 })).some((p) => p.field === 'bankId'));
    const own = one(db, "SELECT id FROM question_banks WHERE slug='autoral-studium'").id;
    assert.ok(submitFails(q({ origin: 'official', bankId: own, year: 2020 })).some((p) => p.field === 'bankId'));
    assert.equal(pub(q({ origin: 'authorial', bankId: own })).status, 'published');
  });

  it('referência só vale verificada; quem cadastrou não verifica; verificação exige papel revisor+', () => {
    assert.throws(() => tax.createReference(db, U.reviewer!, { title: 'X', kind: 'book' }), (e: any) => e.status === 403);
    assert.throws(() => tax.createReference(db, U.editor!, { title: 'X', kind: 'site', url: 'javascript:alert(1)' }), (e: any) => e.code === 'invalid_url');
    const r = tax.createReference(db, U.editor!, { title: 'Lei 9.394/96', kind: 'law', url: 'https://www.planalto.gov.br/', year: 1996 });
    assert.equal(r.verified, false);
    assert.ok(submitFails(q({ referenceIds: [r.id] })).some((p) => p.field === 'referenceIds'));
    assert.ok(submitFails(q({ referenceIds: [9999] })).some((p) => p.field === 'referenceIds'));
    assert.throws(() => tax.verifyReference(db, U.editor!, r.id), (e: any) => e.status === 403);
    const own = tax.createReference(db, U.admin!, { title: 'Minha', kind: 'book' });
    assert.throws(() => tax.verifyReference(db, U.admin!, own.id), (e: any) => e.status === 403);
    setLegalInfo(db, U.editor!, r.id, { legalKey: 'lei-9394-1996', status: 'in_force', consolidatedAt: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) }, new Date());
    assert.equal(tax.verifyReference(db, U.reviewer!, r.id).verified, true);
    const p = pub(q({ referenceIds: [r.id] }));
    assert.deepEqual(rows(db, 'SELECT reference_id r FROM question_references WHERE question_id=?', p.entityId), [{ r: r.id }]);
    assert.deepEqual((snapshot(db, 'question', p.entityId!) as any).referenceIds, [r.id]);
    // republicar sem a referência remove o vínculo
    const d = rev.createDraft(db, U.editor!, { entityType: 'question', entityId: p.entityId!, data: { referenceIds: [] } });
    rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id); rev.publish(db, U.admin!, d.id);
    assert.equal(one(db, 'SELECT COUNT(*) n FROM question_references').n, 0);
  });
});

describe('blocos de aula', () => {
  let db: Db; let U: Record<string, { id: number; role: Role }>; let topicId: number; let mediaId: number;
  beforeEach(() => {
    db = openDb(':memory:'); migrate(db); seedContent(db, contentGoals);
    U = {};
    for (const role of ['reviewer', 'editor', 'admin'] as Role[]) U[role] = { id: Number(db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(`${role}@t.co`, role, 'x', role).lastInsertRowid), role };
    topicId = one(db, 'SELECT id FROM topics LIMIT 1').id;
    mediaId = storeMedia(db, U.editor!, { bytes: PNG, alt: 'Gráfico' }).id;
  });
  afterEach(() => db.close());
  const ld = (blocks: unknown) => ({ topicId, title: 'Aula com blocos', summary: 'Resumo.', xpReward: 20, blocks });
  const pub = (data: object, entityId: number | null = null) => { const d = rev.createDraft(db, U.editor!, { entityType: 'lesson', entityId, data }); rev.submit(db, U.editor!, d.id); rev.approve(db, U.reviewer!, d.id); return rev.publish(db, U.admin!, d.id); };

  it('publicar grava blocos na ordem; republicar substitui; instantâneo == revisão', () => {
    const p = pub(ld([{ kind: 'text', body: '# Título\n\ntexto' }, { kind: 'image', body: 'Legenda', mediaId }, { kind: 'callout', body: '**Atenção**' }]));
    assert.deepEqual(rows(db, 'SELECT position p, kind k, media_id m FROM lesson_blocks WHERE lesson_id=? ORDER BY position', p.entityId), [{ p: 0, k: 'text', m: null }, { p: 1, k: 'image', m: mediaId }, { p: 2, k: 'callout', m: null }]);
    assert.deepEqual(JSON.parse(one(db, 'SELECT data FROM cms_revisions WHERE id=?', p.id).data), snapshot(db, 'lesson', p.entityId!));
    pub({ blocks: [{ kind: 'example', body: 'Só este.' }] }, p.entityId);
    assert.deepEqual(rows(db, 'SELECT kind k FROM lesson_blocks WHERE lesson_id=?', p.entityId), [{ k: 'example' }]);
  });
  it('validações: tipo, vazio, imagem sem mídia/mídia inexistente, limites, HTML perigoso', () => {
    const bad = (blocks: unknown) => { const r = validateLessonData(ld(blocks)); assert.equal(r.ok, false, JSON.stringify(blocks)); };
    bad([{ kind: 'video', body: 'x' }]); bad([{ kind: 'text', body: '  ' }]); bad([{ kind: 'image', body: 'x' }]);
    bad([{ kind: 'text', body: 'x', mediaId: 3 }]); bad(Array.from({ length: 61 }, () => ({ kind: 'text', body: 'x' }))); bad([{ kind: 'text', body: 'x'.repeat(10_001) }]);
    for (const evil of ['<script>alert(1)</script>', 'veja <iframe src=x>', '[clique](javascript:alert(1))', '<img src=x onerror=alert(1)>', '<svg onload=alert(1)>', '< SCRIPT >x', 'data:text/html;base64,AAA']) bad([{ kind: 'text', body: evil }]);
    // texto legítimo parecido não é bloqueado
    for (const ok of ['a < b e c > d', 'As ondas = oscilações', 'Use o operador `<` e `>`', 'ontem = passado; online = conectado']) assert.equal(validateLessonData(ld([{ kind: 'text', body: ok }])).ok, true, ok);
    // mídia inexistente: recusada no envio (DB)
    const d = rev.createDraft(db, U.editor!, { entityType: 'lesson', entityId: null, data: ld([{ kind: 'image', body: '', mediaId: 9999 }]) });
    assert.throws(() => rev.submit(db, U.editor!, d.id), (e: any) => e.status === 422);
  });
  it('imagem só é visível ao aluno se estiver em lição publicada (não arquivada)', () => {
    assert.equal(mediaVisibleToStudents(db, mediaId), false);
    const p = pub(ld([{ kind: 'image', body: '', mediaId }]));
    assert.equal(mediaVisibleToStudents(db, mediaId), true);
    rev.setLiveStatus(db, U.admin!, 'lesson', p.entityId!, 'archived');
    assert.equal(mediaVisibleToStudents(db, mediaId), false);
  });
  it('o banco exige coerência: bloco imagem tem mídia, texto não', () => {
    const l = one(db, 'SELECT id FROM lessons LIMIT 1').id;
    assert.throws(() => db.prepare("INSERT INTO lesson_blocks (lesson_id, position, kind, body) VALUES (?, 0, 'image', '')").run(l), /CHECK/);
    assert.throws(() => db.prepare("INSERT INTO lesson_blocks (lesson_id, position, kind, body, media_id) VALUES (?, 0, 'text', 'x', ?)").run(l, mediaId), /CHECK/);
  });
});

describe('validação de metadados da questão', () => {
  const ok = { lessonId: 1, prompt: 'P?', explanation: 'E.', difficulty: 'facil', source: 's', options: ['a', 'b', 'c', 'd'], correct: 0 };
  it('defaults e limites', () => {
    const r = validateQuestionData(ok) as any;
    assert.deepEqual([r.data.origin, r.data.bankId, r.data.year, r.data.referenceIds], ['authorial', null, null, []]);
    for (const patch of [{ origin: 'x' }, { year: 1800 }, { year: 2101 }, { year: 2020.5 }, { bankId: 0 }, { referenceIds: [1, 1] }, { referenceIds: Array.from({ length: 21 }, (_, i) => i + 1) }]) assert.equal(validateQuestionData({ ...ok, ...patch }).ok, false, JSON.stringify(patch));
  });
});
