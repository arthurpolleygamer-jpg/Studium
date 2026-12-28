import { z } from 'zod';
import type { AppDeps } from '../../app';
import type { LessonContent } from '../../../shared/api';
import { badRequest, notFound, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { can } from '../admin/permissions';
import { requireAuth, requirePermission } from '../auth/middleware';
import { createBackup, listBackups } from './backup';
import { exportQuestionsCsv } from './export';
import { listLive } from './content';
import { coverageReport, getDashboard, questionUsageReport } from './reports';
import { importQuestions, MAX_IMPORT_BYTES } from './import';
import type { Scene } from '../../../shared/scene';
import { AUDIO_TYPES, audioReply, MAX_AUDIO_BYTES, storeAudio } from './audio';
import type { AudioData } from './data';
import { getMedia, MAX_MEDIA_BYTES, mediaVisibleToStudents, storeMedia } from './media';
import * as rev from './revisions';
import { listLegal, setLegalInfo, staleLegalQuestions } from './legal';
import { assignedSubjects } from './scope';
import { createSubject, createTopic, getStructure, setTeacherSubjects } from './structure';
import * as tax from './taxonomy';

const id = (v: string | undefined): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw badRequest('invalid_id', 'Identificador inválido.');
  return n;
};
const qint = (v: string | null, def: number, min: number, max: number): number => {
  if (v === null) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest('invalid_query', 'Parâmetro de consulta inválido.');
  return n;
};

const entityType = z.enum(['lesson', 'question', 'exam']);
const draftCreate = z.object({
  entityType, entityId: z.number().int().positive().nullable(),
  data: z.record(z.string(), z.unknown()).optional(), note: z.string().max(500).optional(),
}).strict();
const draftUpdate = z.object({ data: z.record(z.string(), z.unknown()), note: z.string().max(500).optional() }).strict();
const reasonBody = z.object({ reason: z.string().max(1000) }).strict();
const bankCreate = z.object({
  slug: z.string().max(60), name: z.string().max(120), kind: z.enum(['authorial', 'official', 'licensed']),
  institution: z.string().max(120).optional(), notes: z.string().max(1000).optional(),
}).strict();
const rightsBody = z.object({ status: z.enum(['unverified', 'cleared', 'authorial', 'licensed']), note: z.string().max(1000) }).strict();
const refCreate = z.object({
  title: z.string().max(300), kind: z.enum(['book', 'article', 'law', 'site', 'exam', 'other']),
  url: z.string().max(500).optional(), author: z.string().max(200).optional(), year: z.number().int().min(1000).max(2100).optional(),
}).strict();
const subjectCreate = z.object({ goalId: z.number().int().positive(), slug: z.string().max(60), name: z.string().max(120) }).strict();
const topicCreate = z.object({
  subjectId: z.number().int().positive(), slug: z.string().max(60), name: z.string().max(120),
  description: z.string().max(500), prerequisiteTopicId: z.number().int().positive().nullable().optional(),
}).strict();
const legalBody = z.object({
  legalKey: z.string().max(80), status: z.enum(['in_force', 'repealed', 'superseded']),
  consolidatedAt: z.string().length(10), supersededBy: z.number().int().positive().nullable().optional(),
}).strict();
const subjectsBody = z.object({ subjectIds: z.array(z.number().int().positive()).max(200) }).strict();

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'] as const;

export function registerCmsRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps;

  // ---- estrutura -------------------------------------------------------------------------
  router.get('/api/admin/structure', requirePermission(deps, 'content:read', (ctx) => ({ body: { subjects: getStructure(db, ctx.user) } })));
  router.post('/api/admin/subjects', requirePermission(deps, 'structure:manage', async (ctx) => ({ status: 201, body: createSubject(db, ctx.user, parse(subjectCreate, await ctx.readJson())) })));
  router.post('/api/admin/topics', requirePermission(deps, 'structure:manage', async (ctx) => ({ status: 201, body: createTopic(db, ctx.user, parse(topicCreate, await ctx.readJson())) })));
  router.get('/api/admin/users/:id/subjects', requirePermission(deps, 'users:read', (ctx) => ({ body: { subjectIds: assignedSubjects(db, id(ctx.params.id)) } })));
  router.put('/api/admin/users/:id/subjects', requirePermission(deps, 'users:update_role', async (ctx) => ({
    body: { subjectIds: setTeacherSubjects(db, ctx.user, id(ctx.params.id), parse(subjectsBody, await ctx.readJson()).subjectIds) },
  })));

  // ---- revisões --------------------------------------------------------------------------
  router.get('/api/admin/revisions', requirePermission(deps, 'content:read', (ctx) => {
    const sp = ctx.url.searchParams;
    const status = sp.get('status'); const type = sp.get('entityType'); const entity = sp.get('entityId');
    const st = status === null ? undefined : z.enum(['draft', 'in_review', 'approved', 'published', 'superseded', 'discarded']).safeParse(status);
    const ty = type === null ? undefined : entityType.safeParse(type);
    if ((st && !st.success) || (ty && !ty.success)) throw badRequest('invalid_query', 'Filtro inválido.');
    return {
      body: {
        revisions: rev.listRevisions(db, ctx.user, {
          ...(st?.success ? { status: st.data } : {}), ...(ty?.success ? { entityType: ty.data } : {}),
          ...(entity !== null ? { entityId: qint(entity, 0, 1, Number.MAX_SAFE_INTEGER) } : {}),
          limit: qint(sp.get('limit'), 50, 1, 200), offset: qint(sp.get('offset'), 0, 0, 1_000_000),
        }),
      },
    };
  }));
  router.get('/api/admin/revisions/:id', requirePermission(deps, 'content:read', (ctx) => ({ body: { revision: rev.getRevision(db, id(ctx.params.id), ctx.user) } })));
  router.post('/api/admin/revisions', requirePermission(deps, 'content:draft', async (ctx) => {
    const i = parse(draftCreate, await ctx.readJson());
    return { status: 201, body: { revision: rev.createDraft(db, ctx.user, { entityType: i.entityType, entityId: i.entityId, ...(i.data !== undefined ? { data: i.data } : {}), ...(i.note !== undefined ? { note: i.note } : {}) }) } };
  }));
  router.put('/api/admin/revisions/:id', requirePermission(deps, 'content:draft', async (ctx) => {
    const i = parse(draftUpdate, await ctx.readJson());
    return { body: { revision: rev.updateDraft(db, ctx.user, id(ctx.params.id), i.data, i.note) } };
  }));
  router.post('/api/admin/revisions/:id/submit', requirePermission(deps, 'content:submit', (ctx) => ({ body: { revision: rev.submit(db, ctx.user, id(ctx.params.id)) } })));
  router.post('/api/admin/revisions/:id/approve', requirePermission(deps, 'content:review', async (ctx) => {
    // Corpo opcional (clientes antigos não enviam): { confirmAiReview: true } é exigido só para conteúdo gerado por IA.
    const hasBody = (ctx.req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json');
    const b = hasBody ? parse(z.object({ confirmAiReview: z.boolean().optional() }).strict(), await ctx.readJson()) : {};
    return { body: { revision: rev.approve(db, ctx.user, id(ctx.params.id), { confirmAiReview: b.confirmAiReview === true }) } };
  }));
  router.post('/api/admin/revisions/:id/return', requirePermission(deps, 'content:review', async (ctx) => ({
    body: { revision: rev.returnToDraft(db, ctx.user, id(ctx.params.id), parse(reasonBody, await ctx.readJson()).reason) },
  })));
  router.post('/api/admin/revisions/:id/publish', requirePermission(deps, 'content:publish', (ctx) => ({ body: { revision: rev.publish(db, ctx.user, id(ctx.params.id)) } })));
  router.post('/api/admin/revisions/:id/discard', requirePermission(deps, 'content:draft', (ctx) => ({ body: { revision: rev.discard(db, ctx.user, id(ctx.params.id)) } })));

  router.get('/api/admin/content', requirePermission(deps, 'content:read', (ctx) => {
    const sp = ctx.url.searchParams;
    const type = entityType.safeParse(sp.get('entityType') ?? 'question');
    const st = sp.get('status'); const status = st === null ? undefined : z.enum(['published', 'archived']).safeParse(st);
    if (!type.success || (status && !status.success)) throw badRequest('invalid_query', 'Filtro inválido.');
    const l = sp.get('lessonId'); const q = (sp.get('q') ?? '').trim().slice(0, 100);
    const idsRaw = sp.get('ids'); const ids = idsRaw === null ? undefined : idsRaw.split(',').map((x) => Number(x));
    if (ids && (ids.length === 0 || ids.length > 200 || ids.some((x) => !Number.isInteger(x) || x <= 0))) throw badRequest('invalid_query', 'Lista de ids inválida.');
    return { body: { items: listLive(db, ctx.user, {
      entityType: type.data, ...(status?.success ? { status: status.data } : {}), ...(l !== null ? { lessonId: qint(l, 0, 1, 1_000_000_000) } : {}), ...(q ? { q } : {}), ...(ids ? { ids } : {}),
      limit: qint(sp.get('limit'), 50, 1, 200), offset: qint(sp.get('offset'), 0, 0, 1_000_000) }) } };
  }));

  // ---- arquivar / restaurar --------------------------------------------------------------
  for (const [seg, type] of [['lessons', 'lesson'], ['questions', 'question'], ['exams', 'exam']] as const) {
    router.post(`/api/admin/${seg}/:id/archive`, requirePermission(deps, 'content:publish', (ctx) => { rev.setLiveStatus(db, ctx.user, type, id(ctx.params.id), 'archived'); return { status: 204 }; }));
    router.post(`/api/admin/${seg}/:id/restore`, requirePermission(deps, 'content:publish', (ctx) => { rev.setLiveStatus(db, ctx.user, type, id(ctx.params.id), 'published'); return { status: 204 }; }));
  }

  // ---- bancos e referências --------------------------------------------------------------
  router.get('/api/admin/banks', requirePermission(deps, 'content:read', () => ({ body: { banks: tax.listBanks(db) } })));
  router.post('/api/admin/banks', requirePermission(deps, 'structure:manage', async (ctx) => ({ status: 201, body: { bank: tax.createBank(db, ctx.user, parse(bankCreate, await ctx.readJson())) } })));
  router.put('/api/admin/banks/:id/rights', requirePermission(deps, 'structure:manage', async (ctx) => {
    const b = parse(rightsBody, await ctx.readJson());
    return { body: { bank: tax.setBankRights(db, ctx.user, id(ctx.params.id), b.status, b.note) } };
  }));
  router.get('/api/admin/references', requirePermission(deps, 'content:read', (ctx) => ({
    body: { references: tax.listReferences(db, { limit: qint(ctx.url.searchParams.get('limit'), 100, 1, 200), offset: qint(ctx.url.searchParams.get('offset'), 0, 0, 1_000_000) }) },
  })));
  router.post('/api/admin/references', requirePermission(deps, 'content:draft', async (ctx) => ({ status: 201, body: { reference: tax.createReference(db, ctx.user, parse(refCreate, await ctx.readJson())) } })));
  router.get('/api/admin/legal', requirePermission(deps, 'content:read', (ctx) => ({ body: { sources: listLegal(db, ctx.user, deps.clock()) } })));
  router.get('/api/admin/legal/stale', requirePermission(deps, 'content:read', (ctx) => ({ body: { items: staleLegalQuestions(db, ctx.user, deps.clock()) } })));
  router.put('/api/admin/references/:id/legal', requirePermission(deps, 'content:draft', async (ctx) => {
    const b = parse(legalBody, await ctx.readJson());
    return { body: { source: setLegalInfo(db, ctx.user, id(ctx.params.id), { ...b, supersededBy: b.supersededBy ?? null }, deps.clock()) } };
  }));
  router.post('/api/admin/references/:id/verify', requirePermission(deps, 'content:review', (ctx) => ({ body: { reference: tax.verifyReference(db, ctx.user, id(ctx.params.id)) } })));

  // ---- imagens ---------------------------------------------------------------------------
  router.post('/api/admin/media', requirePermission(deps, 'content:draft', async (ctx) => {
    const raw = ctx.req.headers['x-alt-text'];
    let alt = '';
    try { alt = typeof raw === 'string' ? decodeURIComponent(raw) : ''; } catch { throw badRequest('invalid_alt', 'Texto alternativo inválido.'); }
    const bytes = await ctx.readBytes(MAX_MEDIA_BYTES, IMAGE_TYPES);
    const m = storeMedia(db, ctx.user, { bytes, alt });
    return { status: 201, body: { media: { id: m.id, mime: m.mime, size: m.size, alt: m.alt, url: `/api/media/${m.id}` } } };
  }));
  router.get('/api/media/:id', requireAuth(deps, (ctx) => {
    const mediaId = id(ctx.params.id);
    // Aluno: só imagem de lição publicada. Equipe com leitura de conteúdo: qualquer uma.
    if (!can(ctx.user.role, 'content:read') && !mediaVisibleToStudents(db, mediaId)) throw notFound('Imagem não encontrada.');
    const m = getMedia(db, mediaId);
    return {
      bytes: m.data,
      headers: {
        'Content-Type': m.mime, ETag: `"${m.sha256}"`,
        'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
      },
    };
  }));

  // ---- áudios ----------------------------------------------------------------------------
  router.post('/api/admin/audio', requirePermission(deps, 'content:draft', async (ctx) => {
    let title = ''; try { title = decodeURIComponent(String(ctx.req.headers['x-title'] ?? '')); } catch { throw badRequest('invalid_title', 'Título inválido.'); }
    const a = storeAudio(db, ctx.user, { bytes: await ctx.readBytes(MAX_AUDIO_BYTES, AUDIO_TYPES), title }); return { status: 201, body: { audio: { ...a, url: `/api/audio/${a.id}` } } };
  }));
  router.get('/api/audio/:id', requireAuth(deps, (ctx) => audioReply(db, can(ctx.user.role, 'content:read'), id(ctx.params.id), ctx.req.headers.range)));

  // ---- importação / exportação -----------------------------------------------------------
  const SHEET_TYPES = ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'] as const;
  // Por padrão SIMULA (nada é gravado). Gravar exige commit=1 explícito.
  router.post('/api/admin/import/questions', requirePermission(deps, 'import:run', async (ctx) => {
    const raw = ctx.req.headers['x-filename'];
    let filename = 'arquivo';
    try { if (typeof raw === 'string') filename = decodeURIComponent(raw); } catch { throw badRequest('invalid_filename', 'Nome de arquivo inválido.'); }
    const bytes = await ctx.readBytes(MAX_IMPORT_BYTES, SHEET_TYPES);
    const commit = ctx.url.searchParams.get('commit') === '1';
    const report = await importQuestions(db, ctx.user, { bytes, filename, commit });
    return { status: commit && report.batchId !== null ? 201 : 200, body: { report, committed: report.batchId !== null } };
  }));
  router.get('/api/admin/export/questions', requirePermission(deps, 'export:run', (ctx) => {
    const sp = ctx.url.searchParams;
    const status = sp.get('status');
    if (status !== null && status !== 'published' && status !== 'archived') throw badRequest('invalid_query', 'Status inválido.');
    const lesson = sp.get('lessonId');
    const out = exportQuestionsCsv(db, ctx.user, {
      ...(lesson !== null ? { lessonId: qint(lesson, 0, 1, Number.MAX_SAFE_INTEGER) } : {}),
      ...(status !== null ? { status } : {}),
    });
    return {
      bytes: new TextEncoder().encode(out.csv),
      headers: {
        'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="questoes.csv"',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      },
    };
  }));

  // ---- backups (criar e listar; restaurar só pelo script local) --------------------------
  router.get('/api/admin/dashboard', requirePermission(deps, 'reports:read', (ctx) => ({ body: getDashboard(db, ctx.user) })));
  router.get('/api/admin/reports/coverage', requirePermission(deps, 'reports:read', (ctx) => ({ body: { subjects: coverageReport(db, ctx.user) } })));
  router.get('/api/admin/reports/question-usage', requirePermission(deps, 'reports:read', (ctx) => {
    const l = ctx.url.searchParams.get('lessonId');
    return { body: questionUsageReport(db, ctx.user, {
      lessonId: l === null ? undefined : qint(l, 0, 1, 1_000_000_000),
      limit: qint(ctx.url.searchParams.get('limit'), 50, 1, 200), offset: qint(ctx.url.searchParams.get('offset'), 0, 0, 1_000_000) }) };
  }));

  router.post('/api/admin/backups', requirePermission(deps, 'backup:create', (ctx) => ({
    status: 201, body: { backup: createBackup(db, deps.config.backupDir, ctx.user, deps.config.backupKeep) },
  })));
  router.get('/api/admin/backups', requirePermission(deps, 'backup:create', () => ({ body: { backups: listBackups(deps.config.backupDir) } })));

  // ---- conteúdo da aula para o aluno -----------------------------------------------------
  router.get('/api/lessons/:id/content', requireAuth(deps, (ctx) => {
    const lessonId = id(ctx.params.id);
    const l = db.prepare(
      `SELECT l.id, l.title, l.summary FROM lessons l
        WHERE l.id = ? AND l.status = 'published'
          AND EXISTS (SELECT 1 FROM lesson_questions x JOIN questions q ON q.id = x.question_id WHERE x.lesson_id = l.id AND q.status = 'published')`,
    ).get(lessonId) as { id: number; title: string; summary: string } | undefined;
    if (!l) throw notFound('Lição não encontrada.');
    const blocks = db.prepare(
      `SELECT b.kind, b.body, b.media_id, b.data, m.alt FROM lesson_blocks b LEFT JOIN media m ON m.id = b.media_id
        WHERE b.lesson_id = ? ORDER BY b.position`,
    ).all(lessonId) as { kind: LessonContent['blocks'][number]['kind']; body: string; media_id: number | null; data: string | null; alt: string | null }[];
    const extra = (kind: string, data: string | null) => { if (data === null) return {}; if (kind === 'animation') return { scene: JSON.parse(data) as Scene }; const a = JSON.parse(data) as AudioData; return { audio: { title: a.title, url: a.audioId === null ? null : `/api/audio/${a.audioId}` } }; };
    const body: LessonContent = {
      id: l.id, title: l.title, summary: l.summary,
      blocks: blocks.map((b) => ({ kind: b.kind, body: b.body, image: b.media_id === null ? null : { url: `/api/media/${b.media_id}`, alt: b.alt ?? '' }, ...extra(b.kind, b.data) })),
    };
    return { body };
  }));
}
