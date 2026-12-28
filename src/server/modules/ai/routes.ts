import { z } from 'zod';
import type { AppDeps } from '../../app';
import { HttpError, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requirePermission } from '../auth/middleware';
import { generateQuestionDrafts, listJobs, MAX_QUESTIONS_PER_JOB } from './generate';
import type { LlmProvider } from './llm';

const body = z.object({
  lessonId: z.number().int().positive(), count: z.number().int().min(1).max(MAX_QUESTIONS_PER_JOB),
  difficulty: z.enum(['facil', 'medio', 'dificil']), instructions: z.string().max(300).optional(), legalReferenceId: z.number().int().positive().optional(),
}).strict();

export function registerAiRoutes(router: Router, deps: AppDeps, llm: LlmProvider | null): void {
  const { db } = deps;
  router.get('/api/admin/ai/status', requirePermission(deps, 'ai:generate', () => ({ body: { enabled: llm !== null, sandbox: llm?.sandbox ?? null, provider: llm?.name ?? null } })));
  router.post('/api/admin/ai/question-drafts', requirePermission(deps, 'ai:generate', async (ctx) => {
    if (!llm) throw new HttpError(503, 'ai_not_configured', 'A IA ainda não está configurada.');
    return { status: 201, body: await generateQuestionDrafts(db, llm, ctx.user, parse(body, await ctx.readJson()), deps.clock()) };
  }));
  router.get('/api/admin/ai/jobs', requirePermission(deps, 'ai:generate', (ctx) => {
    const l = Number(ctx.url.searchParams.get('limit') ?? 50);
    return { body: { jobs: listJobs(db, ctx.user, Number.isInteger(l) && l >= 1 && l <= 200 ? l : 50) } };
  }));
}
