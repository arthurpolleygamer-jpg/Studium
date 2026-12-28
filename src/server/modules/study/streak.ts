import { addDays, daysBetween } from '../../lib/time';

/** Folga: protege um dia sem estudo. Ganha-se uma a cada 7 dias estudados seguidos na sequência; guardam-se no máximo 2. */
export const FREEZE_EVERY = 7;
export const FREEZE_MAX = 2;

export interface Streak {
  current: number;
  longest: number;
  activeToday: boolean;
  /** Folgas guardadas agora. */
  freezes: number;
  /** Dias de estudo até ganhar a próxima; null se já tem o máximo guardado. */
  daysToNextFreeze: number | null;
  /** Dias (YYYY-MM-DD) da sequência ATUAL cobertos por folga. */
  frozen: string[];
}

/**
 * Sequência de dias com pelo menos uma questão respondida.
 * `days` são datas locais YYYY-MM-DD; `today` é o dia atual NO FUSO do aluno. Datas futuras são ignoradas.
 *
 * A folga é usada sozinha: cada dia perdido (já encerrado) gasta uma. O dia coberto mantém a sequência viva, mas não
 * soma. Se o buraco for maior que as folgas guardadas, a sequência acaba e elas se vão junto. Hoje nunca gasta folga:
 * o aluno ainda pode estudar.
 *
 * FUNÇÃO PURA do histórico (nada de saldo em tabela): o resultado nunca diverge dos dias estudados. Mudar a regra
 * recalcula o passado; se um dia isso for indesejado, será preciso versionar a regra.
 */
export function computeStreak(days: Iterable<string>, today: string): Streak {
  const sorted = [...new Set(days)].filter((d) => d <= today).sort();
  let current = 0; let longest = 0; let freezes = 0; let frozen: string[] = []; let last: string | null = null;

  /** Fecha `missed` dias perdidos logo depois de `last`. */
  const miss = (missed: number) => {
    if (missed <= 0 || last === null) return;
    if (missed > freezes) { current = 0; freezes = 0; frozen = []; return; }
    for (let i = 1; i <= missed; i++) frozen.push(addDays(last, i));
    freezes -= missed;
  };
  for (const day of sorted) {
    if (last !== null) miss(daysBetween(last, day) - 1);
    current++; longest = Math.max(longest, current); last = day;
    if (current % FREEZE_EVERY === 0) freezes = Math.min(FREEZE_MAX, freezes + 1);
  }
  const activeToday = last === today;
  if (last !== null && !activeToday) miss(daysBetween(last, today) - 1);
  return { current, longest, activeToday, freezes, daysToNextFreeze: freezes >= FREEZE_MAX ? null : FREEZE_EVERY - (current % FREEZE_EVERY), frozen };
}

export interface WeekDay { date: string; studied: boolean; frozen: boolean; isToday: boolean; future: boolean }

/** A semana (segunda a domingo) que contém `today`, com os dias estudados. Datas locais YYYY-MM-DD. */
export function weekOf(days: Iterable<string>, today: string, frozenDays: Iterable<string> = []): WeekDay[] {
  const set = new Set(days); const frozen = new Set(frozenDays);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = domingo
  const monday = addDays(today, -((dow + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, studied: date <= today && set.has(date), frozen: frozen.has(date), isToday: date === today, future: date > today };
  });
}
