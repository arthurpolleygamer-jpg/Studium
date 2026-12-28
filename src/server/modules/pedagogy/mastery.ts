import type { Confidence, Difficulty, MasteryState, TopicMastery } from '../../../shared/api';
import { daysBetween } from '../../lib/time';
import { MASTERY, type MasteryParams } from './config';

export interface MasteryEvent {
  questionId: number;
  correct: boolean;
  difficulty: Difficulty;
  confidence: Confidence | null;
  /** Alternativas da questão quando foi respondida. Sem valor: usa o piso padrão (4). Nulo: não há o que chutar (lacuna, número, discursiva). */
  optionCount?: number | null;
  localDate: string;
  /** Eventos devem chegar em ordem cronológica. */
  answeredAt: string;
}

export interface MasteryContext {
  today: string;
  /** Dificuldades existentes no banco do tópico (para saber se "médio/difícil" é exigível). */
  availableDifficulties: Difficulty[];
  bankSize: number;
  /** Itens de revisão do tópico: vencidos hoje ou antes / vencidos antes de hoje. */
  dueNow: number;
  overdue: number;
  /** Retenção média estimada dos itens do tópico agora, ou null se não houver itens agendados. */
  retention?: number | null;
}

export type MasteryComputation = Omit<TopicMastery, 'topicId' | 'slug' | 'name' | 'subjectSlug' | 'subjectName'>;

const round3 = (x: number) => Math.round(x * 1000) / 1000;
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Limite inferior do intervalo de Wilson para s sucessos (ponderados) em n tentativas (ponderadas). */
export function wilsonLower(s: number, n: number, z: number): number {
  if (n <= 0) return 0;
  const p = s / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return Math.max(0, (center - margin) / denom);
}

/** Desconta o acerto que o chute produziria sozinho. Nunca negativo. */
export const discountGuess = (accuracy: number, floor: number): number => Math.max(0, (accuracy - floor) / (1 - floor));

/**
 * Calcula o estado de domínio de UM tópico a partir dos eventos de resposta. Função PURA.
 * Cada componente é devolvido separado, e `reasons` diz qual regra decidiu o estado.
 * Não existe "nota de domínio" única: acerto bruto não é domínio.
 */
export function computeMastery(events: MasteryEvent[], ctx: MasteryContext, params: MasteryParams = MASTERY): MasteryComputation {
  const p = params;
  const byDifficulty: Record<Difficulty, { answers: number; correct: number }> = {
    facil: { answers: 0, correct: 0 }, medio: { answers: 0, correct: 0 }, dificil: { answers: 0, correct: 0 },
  };
  const lastByQuestion = new Map<number, boolean>();
  const errorsByQuestion = new Map<number, number>();
  const perDay = new Map<string, { n: number; ok: number }>();
  let weightedN = 0, weightedS = 0, weightedFloor = 0, correct = 0;

  // Refazer a mesma questão no mesmo dia, depois de ver a resposta, é memória de curto prazo, não
  // recuperação: só o PRIMEIRO contato do dia com cada questão conta como evidência.
  const seen = new Set<string>();
  const counted = events.filter((e) => {
    const key = `${e.questionId}|${e.localDate}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  for (const e of counted) {
    // Acerto declarado como chute vale meia evidência; erro sempre vale inteiro.
    const w = e.correct && e.confidence === 'chute' ? p.guessedCorrectWeight : 1;
    weightedN += w;
    weightedFloor += w * (e.optionCount === null ? 0 : e.optionCount ? 1 / e.optionCount : p.guessFloor);
    if (e.correct) { weightedS += w; correct++; }
    byDifficulty[e.difficulty].answers++;
    if (e.correct) byDifficulty[e.difficulty].correct++;
    lastByQuestion.set(e.questionId, e.correct);
    if (!e.correct) errorsByQuestion.set(e.questionId, (errorsByQuestion.get(e.questionId) ?? 0) + 1);
    const d = perDay.get(e.localDate) ?? { n: 0, ok: 0 };
    d.n++; if (e.correct) d.ok++;
    perDay.set(e.localDate, d);
  }

  const distinct = lastByQuestion.size;
  const days = [...perDay.keys()].sort();
  const lastDaysAccuracy = days.slice(-3).map((d) => round3(perDay.get(d)!.ok / perDay.get(d)!.n));
  const openErrors = [...lastByQuestion.values()].filter((ok) => !ok).length;
  const recurrentQuestions = [...errorsByQuestion.values()].filter((n) => n >= 2).length;
  const recentSlice = counted.slice(-p.recentWindow);
  const lastContact = events.length ? events[events.length - 1]!.localDate : null; // último contato real, mesmo repetição

  const base = {
    evidence: { answers: events.length, repeatsIgnored: events.length - counted.length, distinctQuestions: distinct, bankSize: ctx.bankSize, correct, studyDays: days.length },
    byDifficulty,
    recent: {
      accuracy: recentSlice.length ? round3(recentSlice.filter((e) => e.correct).length / recentSlice.length) : null,
      lastDaysAccuracy,
    },
    recurrence: { openErrors, recurrentQuestions },
    recency: {
      lastContactDate: lastContact,
      daysSinceContact: lastContact ? Math.max(0, daysBetween(lastContact, ctx.today)) : null,
      dueNow: ctx.dueNow,
      overdue: ctx.overdue,
      estimatedRetention: ctx.retention === undefined || ctx.retention === null ? null : round3(ctx.retention),
    },
  };

  if (distinct < p.minDistinctQuestions) {
    return {
      ...base,
      state: 'sem_evidencia',
      estimate: null,
      reasons: [`Só ${distinct} questão(ões) distinta(s) respondida(s); são necessárias ${p.minDistinctQuestions} para estimar o domínio.`],
    };
  }

  const observed = weightedS / weightedN;
  // Quem só chuta acerta, em média, a média dos pisos das questões que respondeu (25% com 4 alternativas, 20% com 5).
  const floor = weightedFloor / weightedN;
  const correctedPoint = discountGuess(observed, floor);
  const conservative = discountGuess(wilsonLower(weightedS, weightedN, p.z), floor);
  const estimate = { observedAccuracy: round3(observed), correctedPoint: round3(correctedPoint), conservative: round3(conservative) };

  // 1) Frágil: desempenho baixo OU erros que se repetem.
  const fragileReasons: string[] = [];
  if (correctedPoint < p.fragile.maxCorrectedPoint) {
    fragileReasons.push(`Acerto de ${pct(observed)}; descontado o chute esperado (${pct(floor)}), fica em ${pct(correctedPoint)}, abaixo de ${pct(p.fragile.maxCorrectedPoint)}.`);
  }
  if (recurrentQuestions >= p.fragile.minRecurrentQuestions) {
    fragileReasons.push(`${recurrentQuestions} questões foram erradas mais de uma vez.`);
  }
  if (fragileReasons.length) return { ...base, state: 'fragil', estimate, reasons: fragileReasons };

  // 2) Consolidado: TODOS os critérios, e cada um que falha vira motivo de "em desenvolvimento".
  const c = p.consolidated;
  const unmet: string[] = [];
  if (distinct < c.minDistinctQuestions) unmet.push(`Respondeu ${distinct} questões distintas; são necessárias ${c.minDistinctQuestions}.`);
  if (days.length < c.minDays) unmet.push(`Estudou em ${days.length} dia(s); são necessários ${c.minDays} dias diferentes.`);
  if (conservative < c.minConservative) unmet.push(`Estimativa conservadora de ${pct(conservative)}; o mínimo para consolidar é ${pct(c.minConservative)}.`);
  if (ctx.retention !== undefined && ctx.retention !== null && ctx.retention < c.minRetention) {
    unmet.push(`A retenção estimada caiu para ${pct(ctx.retention)} (mínimo ${pct(c.minRetention)}): é hora de revisar.`);
  }
  const lastTwo = days.slice(-2).map((d) => perDay.get(d)!.ok / perDay.get(d)!.n);
  if (lastTwo.length && Math.min(...lastTwo) < c.minRecentDayAccuracy) unmet.push(`Em um dos últimos dias o acerto ficou abaixo de ${pct(c.minRecentDayAccuracy)}.`);
  if (openErrors > 0) unmet.push(`${openErrors} questão(ões) com o último resultado errado.`);
  const needsNonEasy = ctx.availableDifficulties.some((d) => d !== 'facil');
  if (needsNonEasy && byDifficulty.medio.correct + byDifficulty.dificil.correct === 0) {
    unmet.push('Ainda não acertou nenhuma questão de nível médio ou difícil.');
  }

  if (unmet.length === 0) {
    return { ...base, state: 'consolidado', estimate, reasons: ['Todos os critérios de consolidação foram atendidos (evidência, dias, acerto conservador, regularidade, sem erro em aberto e dificuldade).'] };
  }
  return { ...base, state: 'em_desenvolvimento', estimate, reasons: unmet };
}

export const MASTERY_STATES: MasteryState[] = ['sem_evidencia', 'fragil', 'em_desenvolvimento', 'consolidado'];
