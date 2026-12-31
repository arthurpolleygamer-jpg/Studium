import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Confidence, Difficulty } from '../src/shared/api';
import { MASTERY } from '../src/server/modules/pedagogy/config';
import { computeMastery, discountGuess, wilsonLower, type MasteryContext, type MasteryEvent } from '../src/server/modules/pedagogy/mastery';

const ctx = (over: Partial<MasteryContext> = {}): MasteryContext => ({
  today: '2026-11-28', bankSize: 8, availableDifficulties: ['facil', 'medio', 'dificil'], dueNow: 0, overdue: 0, ...over,
});
let n = 0;
const ev = (q: number, correct: boolean, difficulty: Difficulty = 'medio', day = '2026-11-20', confidence: Confidence | null = null): MasteryEvent => ({
  questionId: q, correct, difficulty, confidence, localDate: day, answeredAt: `${day}T12:00:00.${String(n++).padStart(3, '0')}Z`,
});
/** k questões distintas, todas certas, metade num dia e metade em outro. */
const solid = (k: number, difficulty: Difficulty = 'medio', conf: Confidence | null = null) =>
  Array.from({ length: k }, (_, i) => ev(i + 1, true, difficulty, i % 2 ? '2026-11-21' : '2026-11-20', conf));

describe('estados de domínio', () => {
  it('poucas questões distintas: sem evidência e SEM número', () => {
    const r = computeMastery(solid(3), ctx());
    assert.equal(r.state, 'sem_evidencia');
    assert.equal(r.estimate, null);
    assert.match(r.reasons[0]!, /3 questão/);
  });

  it('repetir a MESMA questão não é evidência (quantidade ≠ cobertura)', () => {
    const r = computeMastery(Array.from({ length: 20 }, () => ev(1, true)), ctx());
    assert.equal(r.state, 'sem_evidencia');
    assert.equal(r.evidence.answers, 20);
    assert.equal(r.evidence.distinctQuestions, 1);
  });

  it('100% de acerto em um dia só NÃO é domínio consolidado', () => {
    const r = computeMastery(Array.from({ length: 6 }, (_, i) => ev(i + 1, true)), ctx());
    assert.equal(r.state, 'em_desenvolvimento');
    assert.ok(r.reasons.some((x) => /dia/.test(x)), r.reasons.join('|'));
    assert.equal(r.estimate!.observedAccuracy, 1);
  });

  it('consolidado quando todos os critérios batem', () => {
    const r = computeMastery(solid(6), ctx());
    assert.equal(r.state, 'consolidado');
    assert.ok(r.estimate!.conservative >= MASTERY.consolidated.minConservative);
  });

  it('só acertar fácil não consolida se o tópico tem questões médias/difíceis', () => {
    const r = computeMastery(solid(8, 'facil'), ctx());
    assert.equal(r.state, 'em_desenvolvimento');
    assert.ok(r.reasons.some((x) => /médio ou difícil/.test(x)));
    // mas se o banco do tópico só tem fácil, a exigência não se aplica
    assert.equal(computeMastery(solid(8, 'facil'), ctx({ availableDifficulties: ['facil'] })).state, 'consolidado');
  });

  it('erro em aberto (último resultado errado) impede consolidar, mesmo se TODO o resto estiver bom', () => {
    // 12 questões distintas, 3 dias, 92% de acerto, últimos dias ≥ 80%: só o erro em aberto sobra.
    const events = [
      ...solid(8),
      ev(9, true, 'medio', '2026-11-22'), ev(10, true, 'medio', '2026-11-22'), ev(11, true, 'medio', '2026-11-22'),
      ev(12, true, 'medio', '2026-11-22'), ev(3, false, 'medio', '2026-11-22'),
    ];
    const r = computeMastery(events, ctx());
    assert.equal(r.recurrence.openErrors, 1);
    assert.ok(r.estimate!.conservative >= MASTERY.consolidated.minConservative, 'pré-condição: estimativa conservadora alta');
    assert.equal(r.state, 'em_desenvolvimento');
    assert.deepEqual(r.reasons.length, 1);
    assert.match(r.reasons[0]!, /último resultado errado/);
  });

  it('corrigir o erro depois reabilita a consolidação', () => {
    const events = [
      ...solid(8),
      ev(9, true, 'medio', '2026-11-22'), ev(10, true, 'medio', '2026-11-22'), ev(11, true, 'medio', '2026-11-22'),
      ev(12, true, 'medio', '2026-11-22'), ev(3, false, 'medio', '2026-11-22'), ev(3, true, 'medio', '2026-11-23'),
    ];
    const r = computeMastery(events, ctx());
    assert.equal(r.recurrence.openErrors, 0);
    assert.equal(r.state, 'consolidado');
  });

  it('acerto declarado como "chute" vale meia evidência', () => {
    const certo = computeMastery(solid(6), ctx());
    const chute = computeMastery(solid(6, 'medio', 'chute'), ctx());
    assert.equal(certo.state, 'consolidado');
    assert.equal(chute.state, 'em_desenvolvimento'); // 6 chutes = 3 de evidência efetiva
    assert.ok(chute.estimate!.conservative < certo.estimate!.conservative);
  });

  it('desempenho baixo: frágil, com o chute descontado', () => {
    const r = computeMastery([ev(1, true), ev(2, true), ev(3, false), ev(4, false)], ctx());
    assert.equal(r.state, 'fragil');
    assert.equal(r.estimate!.observedAccuracy, 0.5);
    assert.equal(r.estimate!.correctedPoint, 0.333);
  });

  it('acertar só o que o chute acertaria (25%) vale zero, nunca negativo', () => {
    const r = computeMastery([ev(1, true), ev(2, false), ev(3, false), ev(4, false)], ctx());
    assert.equal(r.estimate!.correctedPoint, 0);
    assert.equal(computeMastery([ev(1, false), ev(2, false), ev(3, false), ev(4, false)], ctx()).estimate!.conservative, 0);
  });

  it('erros recorrentes tornam o tópico frágil mesmo com acerto médio alto', () => {
    const events = [
      ev(1, false, 'medio', '2026-11-18'), ev(1, false, 'medio', '2026-11-19'), ev(2, false, 'medio', '2026-11-18'), ev(2, false, 'medio', '2026-11-19'),
      ...Array.from({ length: 12 }, (_, i) => ev(i + 3, true)),
    ];
    const r = computeMastery(events, ctx());
    assert.equal(r.recurrence.recurrentQuestions, 2);
    assert.ok(r.estimate!.correctedPoint >= MASTERY.fragile.maxCorrectedPoint); // sozinho o acerto não bastaria
    assert.equal(r.state, 'fragil');
  });

  it('desempenho recente e por dificuldade são expostos separadamente', () => {
    const events = [ev(1, false, 'facil'), ev(2, true, 'dificil'), ev(3, true, 'medio'), ev(4, true, 'medio'), ev(5, true), ev(6, true), ev(7, true), ev(8, true)];
    const r = computeMastery(events, ctx());
    assert.equal(r.recent.accuracy, 1); // últimas 6
    assert.deepEqual(r.byDifficulty.facil, { answers: 1, correct: 0 });
    assert.deepEqual(r.byDifficulty.dificil, { answers: 1, correct: 1 });
  });

  it('recência: dias desde o último contato e revisões pendentes', () => {
    const r = computeMastery(solid(6), ctx({ dueNow: 3, overdue: 2 }));
    assert.deepEqual(r.recency, { lastContactDate: '2026-11-21', daysSinceContact: 7, dueNow: 3, overdue: 2, estimatedRetention: null });
  });

  it('todo estado vem com motivos', () => {
    for (const events of [[], solid(3), solid(6), solid(8, 'facil'), [ev(1, false), ev(2, false), ev(3, false), ev(4, false)]]) {
      assert.ok(computeMastery(events, ctx()).reasons.length > 0);
    }
  });

  it('os parâmetros são ajustáveis: mudar a configuração muda o resultado', () => {
    const events = solid(4);
    assert.equal(computeMastery(events, ctx()).state, 'em_desenvolvimento');
    const lenient = { ...MASTERY, consolidated: { ...MASTERY.consolidated, minDistinctQuestions: 4, minConservative: 0.2 } };
    assert.equal(computeMastery(events, ctx(), lenient).state, 'consolidado');
    assert.equal(computeMastery(solid(3), ctx(), { ...MASTERY, minDistinctQuestions: 2 }).state, 'em_desenvolvimento');
  });
});

describe('retenção estimada', () => {
  it('retenção baixa tira o "consolidado" e diz por quê; retenção alta mantém', () => {
    assert.equal(computeMastery(solid(6), ctx({ retention: 0.95 })).state, 'consolidado');
    const r = computeMastery(solid(6), ctx({ retention: 0.55 }));
    assert.equal(r.state, 'em_desenvolvimento');
    assert.deepEqual(r.reasons.length, 1);
    assert.match(r.reasons[0]!, /retenção estimada caiu para 55%/);
    assert.equal(r.recency.estimatedRetention, 0.55);
  });
  it('sem itens agendados (null) a regra não se aplica', () => {
    assert.equal(computeMastery(solid(6), ctx({ retention: null })).state, 'consolidado');
  });
});

describe('repetição no mesmo dia', () => {
  it('só o primeiro contato do dia com cada questão conta; as repetições são informadas', () => {
    // q1: errou, viu a resposta, "acertou" na hora, de novo. Decide o primeiro resultado (erro).
    const events = [ev(1, false), ev(1, true), ev(1, true), ev(2, true), ev(3, true), ev(4, true)];
    const r = computeMastery(events, ctx());
    assert.equal(r.evidence.answers, 6);
    assert.equal(r.evidence.repeatsIgnored, 2);
    assert.equal(r.evidence.distinctQuestions, 4);
    assert.equal(r.estimate!.observedAccuracy, 0.75); // 3 de 4, não 5 de 6
    assert.equal(r.recurrence.openErrors, 1); // o acerto imediato não "limpa" o erro
  });

  it('refazer a lição em sequência não infla o domínio', () => {
    const once = [ev(1, false), ev(2, false), ev(3, true), ev(4, true)];
    const replayed = [...once, ev(1, true), ev(2, true), ev(3, true), ev(4, true)]; // mesma sessão
    const a = computeMastery(once, ctx());
    const b = computeMastery(replayed, ctx());
    assert.deepEqual(b.estimate, a.estimate);
    assert.equal(b.state, a.state);
  });

  it('já em outro dia, a repetição é recuperação de verdade e conta', () => {
    const events = [ev(1, false, 'medio', '2026-11-20'), ev(2, true), ev(3, true), ev(4, true), ev(1, true, 'medio', '2026-11-21')];
    const r = computeMastery(events, ctx());
    assert.equal(r.evidence.repeatsIgnored, 0);
    assert.equal(r.recurrence.openErrors, 0); // corrigido em outro dia
    assert.equal(r.estimate!.observedAccuracy, 0.8);
  });
});

describe('auditoria de evidências (Issue #22)', () => {
  it('estados reais: sem dados e amostra insuficiente são o MESMO estado; só a evidência os distingue', () => {
    const vazio = computeMastery([], ctx());
    const pouco = computeMastery(solid(3), ctx());
    assert.equal(vazio.state, 'sem_evidencia');
    assert.equal(pouco.state, 'sem_evidencia');
    assert.equal(vazio.evidence.answers, 0);
    assert.equal(pouco.evidence.distinctQuestions, 3);
  });

  it('com a amostra mínima, 4 respostas já podem dar "frágil" (limite atual)', () => {
    const r = computeMastery([ev(1, false), ev(2, false), ev(3, false), ev(4, false)], ctx());
    assert.equal(r.state, 'fragil');
    assert.equal(r.evidence.distinctQuestions, MASTERY.minDistinctQuestions);
  });

  it('evidence.correct segue a mesma regra de evidence.answers menos repeatsIgnored', () => {
    const r = computeMastery([ev(1, true), ev(1, true), ev(1, true), ev(2, true), ev(3, true), ev(4, true)], ctx());
    assert.equal(r.evidence.answers, 6);
    assert.equal(r.evidence.repeatsIgnored, 2);
    assert.equal(r.evidence.correct, r.evidence.answers - r.evidence.repeatsIgnored); // 4 de 4, não 4 de 6
  });

  it('pergunta sem número de alternativas (null) não tem piso de chute', () => {
    const e = (q: number, c: boolean): MasteryEvent => ({ ...ev(q, c), optionCount: null });
    const r = computeMastery([e(1, true), e(2, true), e(3, false), e(4, false)], ctx());
    assert.equal(r.estimate!.correctedPoint, 0.5);
  });
});

describe('propriedades do modelo', () => {
  it('wilsonLower cresce com os acertos e com a quantidade de evidência', () => {
    for (let total = 1; total <= 60; total++) {
      for (let s = 1; s <= total; s++) assert.ok(wilsonLower(s, total, 1.645) >= wilsonLower(s - 1, total, 1.645), `${s}/${total}`);
    }
    for (let k = 1; k < 40; k++) assert.ok(wilsonLower(k + 1, k + 1, 1.645) > wilsonLower(k, k, 1.645)); // 100% com mais evidência
    for (let k = 1; k < 40; k++) assert.ok(wilsonLower(4 * (k + 1), 5 * (k + 1), 1.645) > wilsonLower(4 * k, 5 * k, 1.645)); // 80% com mais evidência
  });

  it('discountGuess: 25% → 0; 100% → 1; monótono', () => {
    assert.equal(discountGuess(0.25, 0.25), 0);
    assert.equal(discountGuess(1, 0.25), 1);
    assert.equal(discountGuess(0, 0.25), 0);
    for (let a = 0; a < 1; a += 0.01) assert.ok(discountGuess(a + 0.01, 0.25) >= discountGuess(a, 0.25));
  });

  it('em 600 histórias aleatórias: um acerto nunca piora e um erro nunca melhora a estimativa conservadora', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
    let checked = 0;
    for (let i = 0; i < 600; i++) {
      const len = 4 + Math.floor(rnd() * 20);
      const base: MasteryEvent[] = Array.from({ length: len }, (_, j) => ev(1 + (j % 8), rnd() < 0.65, 'medio', `2026-11-${10 + Math.floor(j / 4)}`));
      const b = computeMastery(base, ctx()).estimate;
      if (!b) continue;
      const up = computeMastery([...base, ev(9, true, 'medio', '2026-11-27')], ctx()).estimate!;
      const down = computeMastery([...base, ev(9, false, 'medio', '2026-11-27')], ctx()).estimate!;
      assert.ok(up.conservative >= b.conservative, `acerto piorou a estimativa na história ${i}`);
      assert.ok(down.conservative <= b.conservative, `erro melhorou a estimativa na história ${i}`);
      checked++;
    }
    assert.ok(checked > 400);
  });

  it('sem estimativa se e somente se há menos questões distintas que o mínimo', () => {
    for (let k = 0; k <= 8; k++) {
      const r = computeMastery(solid(k), ctx());
      assert.equal(r.estimate === null, k < MASTERY.minDistinctQuestions, `k=${k}`);
    }
  });
});
