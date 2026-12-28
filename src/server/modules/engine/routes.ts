import { z } from 'zod';
import type { AppDeps } from '../../app';
import { badRequest, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requirePermission } from '../auth/middleware';
import { getRun, listChanges, listEvents, listRuns } from './history';
import { impact } from './impact';
import { getSettings, listRules } from './knowledge';
import { addTerm, approveTerms, listDictionary, removeTerm, saveRule, saveSettings, setRuleStatus, testRule } from './dictionary';
import { getDocument, getFile, listDocuments, rejectDocument, reprocess, RIGHTS, uploadDocument } from './documents';
import { addNote, decideDuplicate, decideElement, editElement, listElements, mergeElements, restoreElement, setClassification, splitElement, viewElement } from './elements';
import { engineQueue, loadBlocks } from './pipeline';
import { sendProblems, sendToCms } from './publisher';
import { LIMITS } from './types';

// text/plain NÃO é aceito: é um tipo "simples" de CORS (formulário de outro site poderia enviá-lo com o cookie do usuário).
const MIME = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', md: 'text/markdown', csv: 'text/csv', json: 'application/json', txt: 'application/octet-stream' } as const;
const UPLOAD = Object.values(MIME); const id = z.coerce.number().int().positive(); const v = z.number().int().positive(); const terms = z.array(z.string().trim().min(2).max(120)).max(30);
const uploadQ = z.object({ title: z.string().min(1).max(120), subjectId: id, rights: z.enum(RIGHTS), rightsNote: z.string().max(300).default(''), origin: z.string().max(300).default('') }).strict();
const ruleBody = z.object({ nodeId: v, name: z.string().trim().min(1).max(120), allOf: terms, anyOf: terms, noneOf: terms, weight: z.number().int().min(1).max(10) }).strict();

export function registerEngineRoutes(router: Router, deps: AppDeps): void {
  const { db } = deps; const pid = (s: string | undefined): number => { const n = Number(s); if (!Number.isInteger(n) || n < 1) throw badRequest('invalid_id', 'Identificador inválido.'); return n; };
  const full = (user: Parameters<typeof getDocument>[1], n: number) => ({ source: getDocument(db, user, n), blocks: loadBlocks(db, n).map((b) => ({ sequence: b.sequence, type: b.type, raw: b.raw, text: b.text, page: b.page, parent: b.parent, ops: b.ops, level: b.level })), elements: listElements(db, user, n).map((e) => ({ ...e, sendProblems: sendProblems(e) })), runs: listRuns(db, n) });

  router.post('/api/admin/sources', requirePermission(deps, 'sources:manage', async (ctx) => {
    let filename = 'arquivo'; const raw = ctx.req.headers['x-filename']; try { if (typeof raw === 'string') filename = decodeURIComponent(raw); } catch { throw badRequest('invalid_filename', 'Nome de arquivo inválido.'); }
    const q = parse(uploadQ, Object.fromEntries(ctx.url.searchParams)); const bytes = await ctx.readBytes(LIMITS.maxPdfBytes, UPLOAD); const d = uploadDocument(db, ctx.user, { bytes, filename, ...q }, deps.clock());
    await engineQueue(db).settled(d.id, 4000); // arquivo pequeno já volta pronto; grande volta "em processamento" e a tela acompanha
    return { status: 201, body: { source: getDocument(db, ctx.user, d.id) } };
  }));
  router.get('/api/admin/sources', requirePermission(deps, 'content:read', (ctx) => ({ body: { sources: listDocuments(db, ctx.user) } })));
  router.get('/api/admin/sources/:id', requirePermission(deps, 'content:read', (ctx) => ({ body: full(ctx.user, pid(ctx.params.id)) })));
  router.get('/api/admin/sources/:id/file', requirePermission(deps, 'content:read', (ctx) => {
    const f = getFile(db, ctx.user, pid(ctx.params.id)); // sempre como anexo: um arquivo enviado nunca é aberto como página do nosso endereço
    return { bytes: f.bytes, headers: { 'Content-Type': MIME[f.format], 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } };
  }));
  router.post('/api/admin/sources/:id/reprocess', requirePermission(deps, 'sources:manage', async (ctx) => { const n = pid(ctx.params.id); const b = parse(z.object({ mode: z.enum(['full', 'structure', 'classify']) }).strict(), await ctx.readJson()); reprocess(db, ctx.user, n, b.mode); await engineQueue(db).settled(n, 4000); return { body: full(ctx.user, n) }; }));
  router.post('/api/admin/sources/:id/reject', requirePermission(deps, 'sources:manage', async (ctx) => { const n = pid(ctx.params.id); const b = parse(z.object({ reject: z.boolean() }).strict(), await ctx.readJson()); rejectDocument(db, ctx.user, n, b.reject); return { body: full(ctx.user, n) }; }));

  router.get('/api/admin/sources/:id/runs/:number', requirePermission(deps, 'content:read', (ctx) => { const n = pid(ctx.params.id); getDocument(db, ctx.user, n); return { body: getRun(db, n, pid(ctx.params.number)) }; }));
  router.get('/api/admin/elements/:id/history', requirePermission(deps, 'content:read', (ctx) => { const n = pid(ctx.params.id); const e = viewElement(db, ctx.user, n); return { body: { events: listEvents(db, e.documentId, n) } }; }));
  // Observação: quem lê o material no painel pode anotar; não muda o conteúdo nem a decisão.
  router.post('/api/admin/elements/:id/notes', requirePermission(deps, 'content:read', async (ctx) => { const n = pid(ctx.params.id); const b = parse(z.object({ note: z.string().trim().min(1).max(2000) }).strict(), await ctx.readJson()); const e = viewElement(db, ctx.user, n); addNote(db, ctx.user, n, b.note); return { status: 201, body: { events: listEvents(db, e.documentId, n) } }; }));
  router.get('/api/admin/engine/impact', requirePermission(deps, 'content:review', () => ({ body: impact(db) })));
  router.get('/api/admin/engine/changes', requirePermission(deps, 'content:read', (ctx) => { const node = ctx.url.searchParams.get('node'); return { body: { changes: listChanges(db, node === null ? null : pid(node)) } }; }));

  const el = <T extends z.ZodType>(path: string, body: T, run: (user: Parameters<typeof getDocument>[1], n: number, b: z.infer<T>) => unknown) => router.post(`/api/admin/elements/:id${path}`, requirePermission(deps, 'sources:manage', async (ctx) => { const n = pid(ctx.params.id); const doc = viewElement(db, ctx.user, n).documentId; const out = run(ctx.user, n, parse(body, await ctx.readJson())); const focus = typeof out === 'number' ? out : Array.isArray(out) ? out[0] : n; return { body: { ...full(ctx.user, doc), focus } }; }));
  el('/edit', z.object({ version: v, data: z.unknown() }).strict(), (u, n, b) => editElement(db, u, n, b.version, b.data));
  el('/restore', z.object({ version: v }).strict(), (u, n, b) => restoreElement(db, u, n, b.version));
  el('/split', z.object({ version: v, at: z.number().int().min(0) }).strict(), (u, n, b) => splitElement(db, u, n, b.version, b.at));
  el('/merge', z.object({ version: v, withId: v, withVersion: v }).strict(), (u, n, b) => mergeElements(db, u, n, b.version, b.withId, b.withVersion));
  el('/classification', z.object({ version: v, primary: v, secondary: z.array(v).max(10) }).strict(), (u, n, b) => setClassification(db, u, n, b.version, b.primary, b.secondary));
  el('/duplicate', z.object({ version: v, duplicateId: v, decision: z.enum(['same', 'different']).nullable() }).strict(), (u, n, b) => decideDuplicate(db, u, n, b.version, b.duplicateId, b.decision));
  el('/decision', z.object({ version: v, action: z.enum(['approve', 'reject', 'reopen']), reason: z.string().max(300).optional() }).strict(), (u, n, b) => decideElement(db, u, n, b.version, b.action, b.reason));
  el('/send', z.object({ version: v, lessonId: v.nullable() }).strict(), (u, n, b) => sendToCms(db, u, n, b.version, b.lessonId));

  const dict = () => ({ topics: listDictionary(db), rules: listRules(db), settings: getSettings(db) });
  router.get('/api/admin/dictionary', requirePermission(deps, 'content:read', () => ({ body: dict() })));
  router.post('/api/admin/dictionary/topics/:id/approve', requirePermission(deps, 'content:review', async (ctx) => { const b = parse(z.object({ termIds: z.array(v).min(1).max(500) }).strict(), await ctx.readJson()); approveTerms(db, ctx.user, pid(ctx.params.id), b.termIds); return { body: dict() }; }));
  router.post('/api/admin/dictionary/topics/:id/terms', requirePermission(deps, 'content:review', async (ctx) => { const b = parse(z.object({ kind: z.enum(['keyword', 'synonym', 'expression', 'ambiguous', 'exclusion']), term: z.string().trim().min(2).max(120) }).strict(), await ctx.readJson()); addTerm(db, ctx.user, pid(ctx.params.id), b.kind, b.term); return { status: 201, body: dict() }; }));
  router.delete('/api/admin/dictionary/terms/:id', requirePermission(deps, 'content:review', (ctx) => { removeTerm(db, ctx.user, pid(ctx.params.id)); return { body: dict() }; }));
  router.put('/api/admin/dictionary/settings', requirePermission(deps, 'structure:manage', async (ctx) => { saveSettings(db, ctx.user, parse(z.object({ minScore: z.number().min(1).max(50), margin: z.number().min(0).max(0.9) }).strict(), await ctx.readJson())); return { body: dict() }; }));
  router.post('/api/admin/rules', requirePermission(deps, 'structure:manage', async (ctx) => { const r = saveRule(db, ctx.user, null, parse(ruleBody, await ctx.readJson())); return { status: 201, body: { ...dict(), rule: r } }; }));
  router.put('/api/admin/rules/:id', requirePermission(deps, 'structure:manage', async (ctx) => { saveRule(db, ctx.user, pid(ctx.params.id), parse(ruleBody, await ctx.readJson())); return { body: dict() }; }));
  router.post('/api/admin/rules/:id/test', requirePermission(deps, 'structure:manage', (ctx) => { const effect = testRule(db, ctx.user, pid(ctx.params.id)); return { body: { ...dict(), effect } }; }));
  router.post('/api/admin/rules/:id/status', requirePermission(deps, 'structure:manage', async (ctx) => { const b = parse(z.object({ status: z.enum(['active', 'draft', 'retired']), acceptHarm: z.boolean().default(false) }).strict(), await ctx.readJson()); setRuleStatus(db, ctx.user, pid(ctx.params.id), b.status, b.acceptHarm); return { body: dict() }; }));
}
