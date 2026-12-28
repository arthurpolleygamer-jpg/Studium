import type { AuthUser, UserGoal } from '../../shared/api';

/** Estado do app do estudante. `goal: null` = ainda não escolheu o objetivo (onboarding). */
export type AppState =
  | { kind: 'loading' }
  | { kind: 'anon' }
  | { kind: 'error'; message: string }
  | { kind: 'staff-password'; user: AuthUser }
  | { kind: 'onboarding'; user: AuthUser }
  | { kind: 'ready'; user: AuthUser; goal: UserGoal };

/** Fuso do navegador: enviado no cadastro para que "hoje" e a sequência sigam o dia do aluno. */
export const browserTimezone = (): string | undefined => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; }
};
