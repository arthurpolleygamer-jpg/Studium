/**
 * Direitos de acesso. Fonte única: nenhuma rota decide "é pago?" por conta própria; todas perguntam `can`.
 * Regra do plano vigente: assinatura em status active/past_due/canceled COM período ainda não vencido.
 * (past_due e canceled mantêm o acesso até o fim do período já pago; vencido = volta ao gratuito.)
 */
import type { Db } from '../../db/connection';
import { localDate } from '../../lib/time';
import { PLANS, type Feature, type PlanSlug } from './plans';

export interface SubscriptionView { status: 'pending' | 'active' | 'past_due' | 'canceled' | 'expired'; planSlug: 'plus'; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean }

export function subscriptionOf(db: Db, userId: number): SubscriptionView | null {
  const r = db.prepare(`SELECT status, plan_slug, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(userId) as
    { status: SubscriptionView['status']; plan_slug: 'plus'; current_period_end: string | null; cancel_at_period_end: number } | undefined;
  return r ? { status: r.status, planSlug: r.plan_slug, currentPeriodEnd: r.current_period_end, cancelAtPeriodEnd: r.cancel_at_period_end === 1 } : null;
}

export function planOf(db: Db, userId: number, now: Date): PlanSlug {
  const r = db.prepare(
    `SELECT plan_slug FROM subscriptions WHERE user_id = ? AND status IN ('active', 'past_due', 'canceled') AND current_period_end > ? ORDER BY current_period_end DESC LIMIT 1`,
  ).get(userId, now.toISOString()) as { plan_slug: PlanSlug } | undefined;
  return r?.plan_slug ?? 'free';
}

export const can = (db: Db, user: { id: number }, feature: Feature, now: Date): boolean => PLANS[planOf(db, user.id, now)].features.includes(feature);

const period = (user: { timezone: string }, now: Date) => localDate(now, user.timezone);
/** Início do próximo dia local, como instante UTC. Viradas de dia caem em múltiplos de 15 min (fusos de 30/45 min incluídos). */
const nextReset = (user: { timezone: string }, now: Date): string => {
  const today = period(user, now); const STEP = 900_000;
  const start = Math.ceil(now.getTime() / STEP) * STEP;
  for (let t = start; t <= start + 26 * 3600_000; t += STEP) if (period(user, new Date(t)) !== today) return new Date(t).toISOString();
  return new Date(now.getTime() + 24 * 3600_000).toISOString();
};

export interface QuotaView { limit: number; used: number; remaining: number; resetsAt: string }
export function aiQuota(db: Db, user: { id: number; timezone: string }, now: Date): QuotaView {
  const limit = PLANS[planOf(db, user.id, now)].aiRequestsPerDay;
  const used = (db.prepare("SELECT used FROM quota_usage WHERE user_id = ? AND feature = 'ai_requests' AND period = ?").get(user.id, period(user, now)) as { used: number } | undefined)?.used ?? 0;
  return { limit, used, remaining: Math.max(0, limit - used), resetsAt: nextReset(user, now) };
}

/**
 * Consome 1 pedido de IA, de forma ATÔMICA (um único UPDATE condicional): duas requisições simultâneas
 * nunca passam do limite. `allowed:false` não altera nada. Quem chama deve consumir ANTES de chamar o provedor de IA.
 */
export function consumeAiRequest(db: Db, user: { id: number; timezone: string }, now: Date): { allowed: boolean; quota: QuotaView } {
  const limit = PLANS[planOf(db, user.id, now)].aiRequestsPerDay; const p = period(user, now);
  db.prepare("INSERT OR IGNORE INTO quota_usage (user_id, feature, period, used) VALUES (?, 'ai_requests', ?, 0)").run(user.id, p);
  const r = db.prepare("UPDATE quota_usage SET used = used + 1 WHERE user_id = ? AND feature = 'ai_requests' AND period = ? AND used < ?").run(user.id, p, limit);
  return { allowed: Number(r.changes) === 1, quota: aiQuota(db, user, now) };
}

export function entitlementsOf(db: Db, user: { id: number; timezone: string }, now: Date) {
  const plan = planOf(db, user.id, now);
  return { plan, planName: PLANS[plan].name, features: [...PLANS[plan].features], aiQuota: aiQuota(db, user, now), subscription: subscriptionOf(db, user.id) };
}
