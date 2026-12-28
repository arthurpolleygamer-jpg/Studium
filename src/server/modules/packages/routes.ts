import { z } from 'zod';
import type { AppDeps } from '../../app';
import { badRequest, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requirePermission } from '../auth/middleware';
import { authoringGuide, examplePackage } from './guide';
import { applyPath, undoPath } from './paths';
import { advance, getImport, getPackageFile, importPackage, listImports, mapTopic, PACKAGE_LIMITS, previewMedia, receivePackage, rejectPackage } from './service';

const ids = z.array(z.string().min(1).max(120)).min(1).max(5000); const n = z.number().int().positive();
export function registerPackageRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps; const pid = (s: string | undefined): number => { const v = Number(s); if (!Number.isInteger(v) || v < 1) throw badRequest('invalid_id', 'Identificador inválido.'); return v; };
  const file = (bytes: Uint8Array, name: string, type: string) => ({ bytes, headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });

  router.get('/api/admin/packages', requirePermission(deps, 'content:read', (ctx) => ({ body: { imports: listImports(db, ctx.user) } })));
  router.get('/api/admin/packages/guide', requirePermission(deps, 'import:run', () => file(new TextEncoder().encode(authoringGuide(db)), 'studium-guia-do-pacote.md', 'text/markdown; charset=utf-8')));
  router.get('/api/admin/packages/example', requirePermission(deps, 'import:run', async () => file(await examplePackage(), 'exemplo-porcentagem.studium', 'application/zip')));
  router.post('/api/admin/packages', requirePermission(deps, 'import:run', async (ctx) => {
    let name = 'pacote.studium'; const raw = ctx.req.headers['x-filename']; try { if (typeof raw === 'string') name = decodeURIComponent(raw); } catch { throw badRequest('invalid_filename', 'Nome de arquivo inválido.'); }
    const id = await receivePackage(db, ctx.user, await ctx.readBytes(PACKAGE_LIMITS.maxBytes, ['application/zip', 'application/octet-stream']), name); return { status: 201, body: getImport(db, ctx.user, id) };
  }));
  // Quem revisa também vê o pacote (para conferir o conjunto), mas não importa. A regra está no serviço.
  router.get('/api/admin/packages/:id', requirePermission(deps, 'content:read', (ctx) => ({ body: getImport(db, ctx.user, pid(ctx.params.id)) })));
  router.get('/api/admin/packages/:id/file', requirePermission(deps, 'import:run', (ctx) => { const f = getPackageFile(db, ctx.user, pid(ctx.params.id)); return file(f.bytes, f.filename, 'application/zip'); }));
  router.get('/api/admin/packages/:id/media', requirePermission(deps, 'content:read', async (ctx) => { const f = await previewMedia(db, ctx.user, pid(ctx.params.id), ctx.url.searchParams.get('path') ?? ''); return { bytes: f.bytes, headers: { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' } }; }));
  router.post('/api/admin/packages/:id/topics', requirePermission(deps, 'import:run', async (ctx) => { const id = pid(ctx.params.id); const b = parse(z.object({ ref: z.string().min(1).max(200), topicId: n.optional(), createIn: n.optional() }).strict().refine((x) => (x.topicId === undefined) !== (x.createIn === undefined), 'Escolha um assunto ou uma disciplina.'), await ctx.readJson()); mapTopic(db, ctx.user, id, b.ref, b.topicId !== undefined ? { topicId: b.topicId } : { createIn: b.createIn! }); return { body: getImport(db, ctx.user, id) }; }));
  router.post('/api/admin/packages/:id/import', requirePermission(deps, 'import:run', async (ctx) => { const id = pid(ctx.params.id); const b = parse(z.object({ contentIds: ids }).strict(), await ctx.readJson()); const result = await importPackage(db, ctx.user, id, b.contentIds); return { body: { ...getImport(db, ctx.user, id), result } }; }));
  const goal = z.union([z.object({ mode: z.enum(['merge', 'replace']), goalId: n }).strict(), z.object({ mode: z.literal('replace'), newGoal: z.object({ name: z.string().max(120), description: z.string().max(500).default('') }).strict() }).strict()]);
  router.post('/api/admin/packages/:id/paths/:cid/apply', requirePermission(deps, 'structure:manage', async (ctx) => { const id = pid(ctx.params.id); const b = parse(goal, await ctx.readJson()); const path = applyPath(db, ctx.user, id, ctx.params.cid ?? '', b); return { body: { ...getImport(db, ctx.user, id), path } }; }));
  router.post('/api/admin/packages/:id/paths/undo', requirePermission(deps, 'structure:manage', async (ctx) => { const id = pid(ctx.params.id); const b = parse(z.object({ appliedId: n }).strict(), await ctx.readJson()); undoPath(db, ctx.user, id, b.appliedId); return { body: getImport(db, ctx.user, id) }; }));
  router.post('/api/admin/packages/:id/reject', requirePermission(deps, 'import:run', async (ctx) => { const id = pid(ctx.params.id); const b = parse(z.object({ reject: z.boolean() }).strict(), await ctx.readJson()); rejectPackage(db, ctx.user, id, b.reject); return { body: getImport(db, ctx.user, id) }; }));
  router.post('/api/admin/packages/:id/advance', requirePermission(deps, 'content:read', async (ctx) => { const id = pid(ctx.params.id); const b = parse(z.object({ action: z.enum(['submit', 'approve', 'publish']), revisionIds: z.array(n).min(1).max(5000), confirmAiReview: z.boolean().default(false) }).strict(), await ctx.readJson()); const bulk = advance(db, ctx.user, id, b.action, b.revisionIds, b.confirmAiReview); return { body: { ...getImport(db, ctx.user, id), bulk } }; }));
}
