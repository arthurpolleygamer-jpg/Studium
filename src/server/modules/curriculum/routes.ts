/** API da árvore curricular e das trilhas (só equipe). A permissão é conferida aqui e de novo em cada função. */
import { z } from 'zod';
import type { AppDeps } from '../../app';
import { badRequest, notFound, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requirePermission } from '../auth/middleware';
import { assignedSubjects, isScoped } from '../cms/scope';
import { contentOfNode, linkContent, nodesOfContent, unlinkContent } from './content-links';
import { ancestors, createNode, descendants, getNode, getTree, moveNode, nodeHistory, setNodeStatus, updateNode } from './nodes';
import { createPath, getPlan, listPaths, savePlan, setPathStatus } from './paths';
import { confirmRelation, createRelation, listRelations, removeRelation } from './relations';

const id = (v: string | undefined): number => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw badRequest('invalid_id', 'Identificador inválido.'); return n; };
const ref = z.number().int().positive(); const position = z.number().int().min(1).max(100_000); const status = z.enum(['draft', 'published', 'archived']);
const text = { name: z.string().max(200), code: z.string().max(60).nullable().optional(), description: z.string().max(1000).optional(), reference: z.string().max(400).optional(), position: position.optional(), metadata: z.record(z.string().max(40), z.union([z.string().max(500), z.number(), z.boolean()])).optional() };
const nodeBody = z.object({ parentId: ref.nullable(), nodeType: z.string().max(40), slug: z.string().max(80), status: status.optional(), ...text }).strict();
const patchBody = z.object({ version: ref, ...text, name: text.name.optional() }).strict();
const moveBody = z.object({ version: ref, parentId: ref.nullable(), position: position.optional() }).strict();
const statusBody = z.object({ version: ref, status }).strict();
const relationBody = z.object({ kind: z.enum(['requires', 'related']), fromId: ref, toId: ref }).strict();
const pathBody = z.object({ goalId: ref, slug: z.string().max(80), name: z.string().max(200), description: z.string().max(500).optional() }).strict();
const linkBody = z.object({ type: z.enum(['lesson', 'question']), id: ref, nodeId: ref }).strict();
/** Itens não são `.strict()`: a tela devolve o que leu, e `lessonVersion`/`currentVersion` são só de leitura (ignorados aqui). */
const planBody = z.object({ version: ref, sections: z.array(z.object({ nodeId: ref, stages: z.array(z.object({ nodeId: ref, requires: z.array(ref).max(20).default([]), items: z.array(z.object({ lessonId: ref, required: z.boolean().default(true) })).max(200) }).strict()).max(1000) }).strict()).max(100) }).strict();

export function registerCurriculumRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps;
  const mine = (user: { id: number; role: never }) => (isScoped(user) ? assignedSubjects(db, user.id) : undefined);

  router.get('/api/admin/curriculum', requirePermission(deps, 'content:read', (ctx) => ({ body: { types: db.prepare('SELECT slug, name, role FROM node_types ORDER BY position').all(), tree: getTree(db, mine(ctx.user as never)) } })));
  router.post('/api/admin/curriculum/nodes', requirePermission(deps, 'structure:manage', async (ctx) => ({ status: 201, body: { node: createNode(db, ctx.user, parse(nodeBody, await ctx.readJson())) } })));
  router.put('/api/admin/curriculum/nodes/:id', requirePermission(deps, 'structure:manage', async (ctx) => { const { version, ...p } = parse(patchBody, await ctx.readJson()); return { body: { node: updateNode(db, ctx.user, id(ctx.params.id), version, p) } }; }));
  router.post('/api/admin/curriculum/nodes/:id/move', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(moveBody, await ctx.readJson()); return { body: { node: moveNode(db, ctx.user, id(ctx.params.id), b.version, b.parentId, b.position) } }; }));
  router.post('/api/admin/curriculum/nodes/:id/status', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(statusBody, await ctx.readJson()); return { body: { node: setNodeStatus(db, ctx.user, id(ctx.params.id), b.version, b.status) } }; }));
  router.get('/api/admin/curriculum/nodes/:id', requirePermission(deps, 'content:read', (ctx) => {
    const n = getNode(db, id(ctx.params.id)); const scope = mine(ctx.user as never);
    if (scope && !(n.subjectId !== null && scope.includes(n.subjectId))) throw notFound('Elemento curricular não encontrado.');
    return { body: { node: n, ancestors: ancestors(db, n.id), descendants: descendants(db, n.id), content: contentOfNode(db, n.id), history: nodeHistory(db, n.id), relations: listRelations(db, n.id) } };
  }));
  router.post('/api/admin/curriculum/relations', requirePermission(deps, 'structure:manage', async (ctx) => ({ status: 201, body: { relation: createRelation(db, ctx.user, parse(relationBody, await ctx.readJson())) } })));
  router.post('/api/admin/curriculum/relations/:id/confirm', requirePermission(deps, 'content:review', (ctx) => ({ body: { relation: confirmRelation(db, ctx.user, id(ctx.params.id)) } })));
  router.delete('/api/admin/curriculum/relations/:id', requirePermission(deps, 'structure:manage', (ctx) => { removeRelation(db, ctx.user, id(ctx.params.id)); return { status: 204 }; }));

  router.get('/api/admin/content/:type/:id/nodes', requirePermission(deps, 'content:read', (ctx) => {
    const type = ctx.params.type; if (type !== 'lesson' && type !== 'question') throw notFound(); const r = nodesOfContent(db, type, id(ctx.params.id)); const scope = mine(ctx.user as never);
    if (scope && !(r.main.subjectId !== null && scope.includes(r.main.subjectId))) throw notFound('Conteúdo não encontrado.'); return { body: r };
  }));
  router.post('/api/admin/curriculum/links', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(linkBody, await ctx.readJson()); return { status: 201, body: linkContent(db, ctx.user, b.type, b.id, b.nodeId) }; }));
  router.post('/api/admin/curriculum/links/remove', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(linkBody, await ctx.readJson()); return { body: unlinkContent(db, ctx.user, b.type, b.id, b.nodeId) }; }));

  router.get('/api/admin/paths', requirePermission(deps, 'structure:manage', () => ({ body: { paths: listPaths(db) } })));
  router.get('/api/admin/paths/:id', requirePermission(deps, 'structure:manage', (ctx) => ({ body: { path: getPlan(db, id(ctx.params.id)) } })));
  router.post('/api/admin/paths', requirePermission(deps, 'structure:manage', async (ctx) => ({ status: 201, body: { path: createPath(db, ctx.user, parse(pathBody, await ctx.readJson())) } })));
  router.put('/api/admin/paths/:id', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(planBody, await ctx.readJson()); return { body: { path: savePlan(db, ctx.user, id(ctx.params.id), b.version, b.sections) } }; }));
  router.post('/api/admin/paths/:id/status', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(statusBody, await ctx.readJson()); return { body: { path: setPathStatus(db, ctx.user, id(ctx.params.id), b.version, b.status) } }; }));
}
