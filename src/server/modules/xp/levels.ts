import type { XpSummary } from '../../../shared/api';

/** XP por questão acertada pela primeira vez (por usuário). */
export const XP_FIRST_CORRECT = 10;
/** XP por acerto em revisão vencida; menor que o da primeira vez, pois é repetição. */
export const XP_REVIEW_CORRECT = 5;

/** Patentes: o XP mínimo de cada uma (do design aprovado). Em ordem crescente. */
export const RANKS = [
  { name: 'Aspirante', minXp: 0 },
  { name: 'Explorador', minXp: 500 },
  { name: 'Navegador', minXp: 1500 },
  { name: 'Cartógrafo', minXp: 4000 },
  { name: 'Mestre', minXp: 9000 },
] as const;

/** XP necessário para ALCANÇAR o nível n (n ≥ 1): 0, 100, 300, 600, 1000, 1500... */
export function xpForLevel(n: number): number {
  return 50 * n * (n - 1);
}

/** Nível correspondente a `xp` (inteiro ≥ 0). */
export function levelForXp(xp: number): number {
  if (xp < 0 || !Number.isFinite(xp)) throw new RangeError('XP inválido');
  let n = Math.floor((1 + Math.sqrt(1 + (4 * xp) / 50)) / 2);
  // Corrige eventual erro de arredondamento do ponto flutuante nas fronteiras.
  while (xpForLevel(n + 1) <= xp) n++;
  while (n > 1 && xpForLevel(n) > xp) n--;
  return Math.max(1, n);
}

export function summarize(totalXp: number): XpSummary {
  const level = levelForXp(totalXp);
  const floor = xpForLevel(level);
  const ceil = xpForLevel(level + 1);
  const rankIdx = RANKS.reduce((acc, r, i) => (totalXp >= r.minXp ? i : acc), 0);
  const next = RANKS[rankIdx + 1];
  return {
    totalXp,
    level,
    xpIntoLevel: totalXp - floor,
    xpForNextLevel: ceil - floor,
    rank: RANKS[rankIdx]!.name,
    nextRank: next ? { name: next.name, xpNeeded: next.minXp - totalXp } : null,
  };
}
