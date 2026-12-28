/**
 * Modelo de memória por item, usado para agendar revisões. Funções PURAS.
 *
 * Estabilidade S = dias até a chance de lembrar cair a 90% (a meta). Retenção estimada:
 *   R(t) = meta^(t / S)         (com meta = 0,9, R(S) = 0,9)
 * O intervalo até a próxima revisão é S × multiplicador individual do aluno. Com meta de 90%
 * e multiplicador 1, intervalo = S.
 *
 * Todos os números são heurísticas (config.ts). O multiplicador individual é ESTIMADO dos
 * resultados do próprio aluno (estimateMultiplier), com encolhimento para 1 quando há pouca evidência.
 */
import type { Confidence, Difficulty } from '../../../shared/api';
import { SRS, type SrsParams } from '../pedagogy/config';

const DEFAULT_OPTIONS = 4;

/** Probabilidade estimada de lembrar após `elapsedDays` dias, dado `stability`. */
export function retrievability(elapsedDays: number, stability: number, target = SRS.targetRetention): number {
  return Math.pow(target, Math.max(0, elapsedDays) / stability);
}

/** Estabilidade no primeiro contato com a questão. */
export function initialStability(correct: boolean, confidence: Confidence | null, p: SrsParams = SRS): number {
  if (!correct) return p.initial.erro;
  if (confidence === 'chute') return p.initial.chute;
  if (confidence === 'duvida') return p.initial.duvida;
  return p.initial.certeza;
}

export interface NextInput {
  stability: number;
  lapses: number;
  elapsedDays: number;
  correct: boolean;
  confidence: Confidence | null;
  difficulty: Difficulty;
}

export interface NextState {
  stability: number;
  lapses: number;
  retrievabilityAtReview: number;
}

/** Nova estabilidade após uma revisão (a partir do segundo contato). */
export function nextState(i: NextInput, p: SrsParams = SRS): NextState {
  const r = retrievability(i.elapsedDays, i.stability, p.targetRetention);
  if (!i.correct) {
    return {
      stability: Math.max(p.fail.minStability, i.stability * p.fail.factor),
      lapses: i.lapses + 1,
      retrievabilityAtReview: r,
    };
  }
  const g = p.growth;
  const rel = Math.min(g.relGainMax, Math.max(g.relGainMin, (1 - r) / (1 - p.targetRetention)));
  const conf = i.confidence === null ? g.confidence.semInformacao : g.confidence[i.confidence];
  const hardness = g.difficulty[i.difficulty] * (1 + g.lapsePenalty * Math.min(i.lapses, g.lapseCap));
  return {
    stability: i.stability * (1 + (g.base * rel * conf) / hardness),
    lapses: i.lapses,
    retrievabilityAtReview: r,
  };
}

/** Dias até a próxima revisão, em número inteiro entre 1 e o máximo. */
export function intervalFor(stability: number, multiplier = 1, p: SrsParams = SRS): number {
  const days = (stability * multiplier * Math.log(p.targetRetention)) / Math.log(0.9);
  return Math.min(p.maxIntervalDays, Math.max(1, Math.round(days)));
}

export interface Observation {
  elapsedDays: number;
  stabilityBefore: number;
  correct: boolean;
  /** Alternativas da questão na época (define o acerto por chute). */
  optionCount?: number;
}

export interface Personalization {
  /** >1: o aluno retém melhor que o modelo (intervalos maiores); <1: esquece mais rápido. */
  multiplier: number;
  observations: number;
  /** false enquanto há poucas observações: o multiplicador fica em 1. */
  active: boolean;
}

/**
 * Estima o multiplicador m tal que a retenção real do aluno é R = meta^(t / (m·S)).
 * Máxima verossimilhança (grade de m), com acerto observado = chute + (1 − chute)·R, e
 * penalidade (ln m)² × priorStrength que encolhe a estimativa para 1 com pouca evidência.
 */
export function estimateMultiplier(obs: Observation[], p: SrsParams = SRS): Personalization {
  const c = p.calibration;
  if (obs.length < c.minObservations) return { multiplier: 1, observations: obs.length, active: false };

  const loglik = (m: number): number => {
    let ll = 0;
    for (const o of obs) {
      const r = Math.pow(p.targetRetention, o.elapsedDays / (m * o.stabilityBefore));
      const guess = 1 / (o.optionCount ?? DEFAULT_OPTIONS);
      const pc = guess + (1 - guess) * r;
      ll += Math.log(o.correct ? pc : 1 - pc);
    }
    return ll - c.priorStrength * Math.log(m) ** 2;
  };

  let best = 1, bestLl = -Infinity;
  for (let k = Math.round(c.minMultiplier * 100); k <= Math.round(c.maxMultiplier * 100); k += 5) {
    const m = k / 100;
    const ll = loglik(m);
    if (ll > bestLl) { bestLl = ll; best = m; }
  }
  return { multiplier: best, observations: obs.length, active: true };
}
