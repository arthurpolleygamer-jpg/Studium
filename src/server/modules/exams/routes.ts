import { z } from 'zod';
import type { AppDeps } from '../../app';
import { HttpError, badRequest, parse } from '../../http/errors';
import type { Router } from '../../http/router';
import { requireAuth } from '../auth/middleware';
import { can } from '../billing/entitlements';
import { salesAllowed } from '../billing/plans';
import type { PaymentProvider } from '../billing/provider';
import { finishExam, getExam, listExams, saveExamAnswer, startExam } from './service';

const answer = z.object({ questionId: z.number().int().positive(), position: z.number().int().min(0).max(9).nullable().optional(), response: z.record(z.string(), z.unknown()).nullable().optional(), flagged: z.boolean() }).strict();
const id = (v: string | undefined): number => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw badRequest('invalid_id', 'Identificador inválido.'); return n; };

export function registerExamRoutes(router: Router, deps: AppDeps, payments: PaymentProvider | null): void {
  const { db, clock } = deps;
  // Benefício do Plus. Enquanto não há como assinar (vendas fechadas), fica aberto a todos: ninguém é barrado por algo que não pode comprar.
  const selling = payments !== null && salesAllowed(payments.sandbox);
  const locked = (user: { id: number }) => selling && !can(db, user, 'exams', clock());

  router.get('/api/exams', requireAuth(deps, (ctx) => ({ body: { locked: locked(ctx.user), items: listExams(db, ctx.user, clock()) } })));
  router.post('/api/exams/:id/attempts', requireAuth(deps, (ctx) => {
    if (locked(ctx.user)) throw new HttpError(403, 'plan_required', 'Os simulados fazem parte do plano Plus.');
    return { body: startExam(db, ctx.user, id(ctx.params.id), clock()) };
  }));
  // Quem já começou termina e revê, mesmo que o plano acabe no meio.
  router.get('/api/exam-attempts/:id', requireAuth(deps, (ctx) => ({ body: getExam(db, ctx.user, id(ctx.params.id), clock()) })));
  router.put('/api/exam-attempts/:id/answers', requireAuth(deps, async (ctx) => { saveExamAnswer(db, ctx.user, id(ctx.params.id), parse(answer, await ctx.readJson()), clock()); return { status: 204 }; }));
  router.post('/api/exam-attempts/:id/finish', requireAuth(deps, (ctx) => ({ body: finishExam(db, ctx.user, id(ctx.params.id), clock()) })));
}
