/**
 * Planos e direitos de acesso. ⚠ PROVISÓRIO: a divisão gratuito × pago ainda NÃO foi decidida pelo
 * responsável pelo produto. Os valores abaixo são marcadores para o sistema funcionar em sandbox e
 * devem ser confirmados antes de qualquer cobrança real. Mudar aqui é a única edição necessária.
 * (Os PREÇOS ficam no banco, versionados — ver catalog.ts.)
 */
export const PLANS_ARE_PROVISIONAL = true;

export const FEATURES = ['exams', 'ai_tutor', 'advanced_stats'] as const;
export type Feature = (typeof FEATURES)[number];
export type PlanSlug = 'free' | 'plus';
export const PAID_PLANS = ['plus'] as const;

export interface PlanDef { name: string; features: readonly Feature[]; /** pedidos de IA por dia (fuso do aluno) */ aiRequestsPerDay: number }

export const PLANS: Record<PlanSlug, PlanDef> = {
  free: { name: 'Gratuito', features: ['ai_tutor'], aiRequestsPerDay: 3 },
  plus: { name: 'STUDIUM Plus', features: ['exams', 'ai_tutor', 'advanced_stats'], aiRequestsPerDay: 50 },
};

/**
 * Recursos que JÁ funcionam para o estudante. O que o Plus promete e não está aqui ainda não existe.
 * Acrescente aqui só quando o recurso estiver no ar.
 */
export const AVAILABLE_FEATURES: readonly Feature[] = ['exams'];

/**
 * Trava de venda: dinheiro REAL só depois que a divisão de planos for decidida e tudo o que o plano pago
 * promete existir. Em sandbox (ninguém é cobrado) o fluxo continua testável.
 */
export function salesAllowed(sandbox: boolean, provisional: boolean = PLANS_ARE_PROVISIONAL, available: readonly Feature[] = AVAILABLE_FEATURES): boolean {
  return sandbox || (!provisional && PLANS.plus.features.every((f) => available.includes(f)));
}
