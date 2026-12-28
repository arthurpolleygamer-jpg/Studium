/**
 * Parâmetros do motor pedagógico. Tudo que é "número escolhido" mora aqui, com justificativa
 * e status. Status `heurística` = escolha razoável SEM calibração com dados reais de alunos.
 * Mudou algo? Incremente PEDAGOGY_VERSION: a versão acompanha toda resposta da API, então
 * resultados antigos e novos nunca são confundidos. Documentação: docs/pedagogia.md.
 */
export const PEDAGOGY_VERSION = 'v2-heuristica';

export interface MasteryParams {
  /** Acerto esperado de quem chuta quando o evento não diz quantas alternativas havia (4). Fato do formato, não calibração. */
  guessFloor: number;
  /** z do limite inferior de Wilson. 1,645 = 95% unilateral (convenção estatística). */
  z: number;
  /** Peso de um acerto declarado como "chute": conta como meia evidência. Heurística. */
  guessedCorrectWeight: number;
  /** Questões DISTINTAS respondidas abaixo disso: "sem evidência" (não se mostra nota). Heurística. */
  minDistinctQuestions: number;
  consolidated: {
    minDistinctQuestions: number;
    minDays: number;
    /** Limite inferior do acerto, já descontado o chute. */
    minConservative: number;
    /** Acerto mínimo em cada um dos 2 últimos dias de estudo (evita queda recente). */
    minRecentDayAccuracy: number;
    /** Retenção estimada média dos itens do tópico (modelo de memória) para continuar "consolidado". */
    minRetention: number;
  };
  fragile: {
    /** Acerto estimado (descontado o chute) abaixo disso => frágil. */
    maxCorrectedPoint: number;
    /** Questões erradas 2+ vezes (recorrência) a partir daqui => frágil. */
    minRecurrentQuestions: number;
  };
  /** Janela (nº de respostas) do indicador de desempenho recente. */
  recentWindow: number;
}

export const MASTERY: MasteryParams = {
  guessFloor: 0.25,
  z: 1.645,
  guessedCorrectWeight: 0.5,
  minDistinctQuestions: 4,
  consolidated: { minDistinctQuestions: 6, minDays: 2, minConservative: 0.45, minRecentDayAccuracy: 0.7, minRetention: 0.7 },
  fragile: { maxCorrectedPoint: 0.5, minRecurrentQuestions: 2 },
  recentWindow: 6,
};

export interface SrsParams {
  /** Probabilidade de lembrar em que se quer revisar. Com 0,9, intervalo = estabilidade. */
  targetRetention: number;
  /** Estabilidade inicial (dias) no primeiro contato, conforme resultado e confiança. Heurística. */
  initial: { certeza: number; duvida: number; chute: number; erro: number };
  /** Após erro: estabilidade × factor, com piso. Heurística. */
  fail: { factor: number; minStability: number };
  growth: {
    /** S' = S × (1 + base × relGain × confiança ÷ dificuldade) no acerto. Com revisão pontual, dobra. */
    base: number;
    /** relGain = (1 − R) ÷ (1 − meta), limitado a [min, max]: lembrar com MAIS esforço (R menor) fortalece mais. */
    relGainMin: number;
    relGainMax: number;
    /** Acerto menos confiável cresce menos. */
    confidence: { certeza: number; duvida: number; chute: number; semInformacao: number };
    /** Divisores por dificuldade autoral da questão (não calibrada). */
    difficulty: { facil: number; medio: number; dificil: number };
    /** Cada recaída (erro) aumenta o divisor em lapsePenalty, até lapseCap recaídas. */
    lapsePenalty: number;
    lapseCap: number;
  };
  maxIntervalDays: number;
  calibration: {
    /** Observações de revisão necessárias para ligar a personalização. */
    minObservations: number;
    /** Força do encolhimento em direção a "sem ajuste" (como se fossem N observações a favor de 1). */
    priorStrength: number;
    minMultiplier: number;
    maxMultiplier: number;
  };
}

export const SRS: SrsParams = {
  targetRetention: 0.9,
  initial: { certeza: 3, duvida: 2, chute: 1, erro: 1 },
  fail: { factor: 0.3, minStability: 1 },
  growth: {
    base: 1,
    relGainMin: 0.1,
    relGainMax: 2,
    confidence: { certeza: 1, duvida: 0.75, chute: 0.5, semInformacao: 1 },
    difficulty: { facil: 0.85, medio: 1, dificil: 1.25 },
    lapsePenalty: 0.1,
    lapseCap: 5,
  },
  maxIntervalDays: 365,
  calibration: { minObservations: 20, priorStrength: 10, minMultiplier: 0.5, maxMultiplier: 2 },
};
