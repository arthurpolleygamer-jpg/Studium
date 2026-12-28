/**
 * "Reportar problema" numa questão. Privacidade: a equipe vê o motivo e o texto, NUNCA quem avisou.
 * Só reporta quem já respondeu a questão (não serve para sondar questões alheias à trilha da pessoa).
 */
import { z } from 'zod';
import type { AppDeps } from '../../app';
import { REPORT_REASONS, type QuestionReportGroup } from '../../../shared/api';
import { transaction } from '../../db/connection';
import { HttpError, badRequest, notFound, parse } from '../../http/errors';
import { RateLimiter } from '../../http/rate-limit';
import type { Router } from '../../http/router';
import { recordAudit } from '../admin/audit';
import { hasAnswered } from '../answers/registry';
import { requireAuth, requirePermission } from '../auth/middleware';
import { assertInScope, assignedSubjects, isScoped, subjectOfEntity } from '../cms/scope';

const body = z.object({ reason: z.enum(REPORT_REASONS), note: z.string().trim().max(500, 'Use até 500 caracteres.').optional() }).strict()
  .refine((b) => b.reason !== 'other' || !!b.note, { message: 'Conte o que está errado.', path: ['note'] });
const resolveBody = z.object({ upTo: z.number().int().positive() }).strict();
const id = (v: string | undefined): number => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw badRequest('invalid_id', 'Identificador inválido.'); return n; };

export function registerFeedbackRoutes(router: Router, deps: AppDeps): void {
  const { db, clock } = deps;
  const limiter = new RateLimiter(20, 24 * 60 * 60_000);

  router.post('/api/questions/:id/reports', requireAuth(deps, async (ctx) => {
    const questionId = id(ctx.params.id); const b = parse(body, await ctx.readJson());
    if (!hasAnswered(db, ctx.userId, questionId)) throw notFound('Questão não encontrada.');
    if (!limiter.hit(String(ctx.userId))) throw new HttpError(429, 'too_many_requests', 'Você já enviou muitos avisos hoje. Obrigado pela ajuda!');
    // Repetir o aviso atualiza o que ainda está em aberto: uma pessoa conta uma vez por questão.
    db.prepare(`INSERT INTO question_reports (user_id, question_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, question_id) WHERE resolved_at IS NULL DO UPDATE SET reason = excluded.reason, note = excluded.note, created_at = excluded.created_at`)
      .run(ctx.userId, questionId, b.reason, b.note ?? '', clock().toISOString());
    return { status: 204 };
  }));

  router.get('/api/admin/question-reports', requirePermission(deps, 'content:read', (ctx) => {
    const scope = isScoped(ctx.user) ? new Set(assignedSubjects(db, ctx.userId)) : null;
    const rows = db.prepare(`SELECT r.id, r.question_id, r.reason, r.note, r.created_at, q.prompt, l.title lesson, s.id sid, s.name subject
      FROM question_reports r JOIN questions q ON q.id = r.question_id JOIN lessons l ON l.id = q.lesson_id JOIN topics t ON t.id = l.topic_id JOIN subjects s ON s.id = t.subject_id
      WHERE r.resolved_at IS NULL ORDER BY r.id DESC LIMIT 2000`).all() as { id: number; question_id: number; reason: QuestionReportGroup['reports'][number]['reason']; note: string; created_at: string; prompt: string; lesson: string; sid: number; subject: string }[];
    const groups = new Map<number, QuestionReportGroup>();
    for (const r of rows) {
      if (scope && !scope.has(r.sid)) continue;
      const g = groups.get(r.question_id) ?? { questionId: r.question_id, prompt: r.prompt, lessonTitle: r.lesson, subjectName: r.subject, upTo: r.id, reports: [] };
      g.reports.push({ reason: r.reason, note: r.note, day: r.created_at.slice(0, 10) }); groups.set(r.question_id, g);
    }
    return { body: { items: [...groups.values()].sort((a, b) => b.reports.length - a.reports.length || b.upTo - a.upTo) } };
  }));

  /** Encerra os avisos vistos até `upTo`: o que chegar enquanto alguém lê a lista continua aberto. */
  router.post('/api/admin/question-reports/:id/resolve', requirePermission(deps, 'content:draft', async (ctx) => {
    const questionId = id(ctx.params.id); const { upTo } = parse(resolveBody, await ctx.readJson());
    assertInScope(db, ctx.user, [subjectOfEntity(db, 'question', questionId)]);
    const n = transaction(db, () => {
      const r = Number(db.prepare('UPDATE question_reports SET resolved_at = ?, resolved_by = ? WHERE question_id = ? AND resolved_at IS NULL AND id <= ?').run(clock().toISOString(), ctx.userId, questionId, upTo).changes);
      if (r > 0) recordAudit(db, { actor: ctx.user, action: 'question_report.resolve', targetType: 'question', targetId: questionId, detail: { count: r } });
      return r;
    });
    if (n === 0) throw notFound('Nenhum aviso em aberto para esta questão.');
    return { body: { resolved: n } };
  }));
}
