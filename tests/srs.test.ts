import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SRS } from '../src/server/modules/pedagogy/config';
import {
  estimateMultiplier, initialStability, intervalFor, nextState, retrievability, type NextInput, type Observation,
} from '../src/server/modules/review/schedule';

const base: NextInput = { stability: 10, lapses: 0, elapsedDays: 10, correct: true, confidence: null, difficulty: 'medio' };
const next = (o: Partial<NextInput> = {}) => nextState({ ...base, ...o });

describe('retenção estimada', () => {
  it('é 90% quando se revisa exatamente na estabilidade, 100% no instante 0, e decai', () => {
    assert.ok(Math.abs(retrievability(10, 10) - 0.9) < 1e-12);
    assert.equal(retrievability(0, 10), 1);
    let last = 1;
    for (let t = 1; t <= 100; t++) { const r = retrievability(t, 10); assert.ok(r < last && r > 0); last = r; }
  });
  it('quanto maior a estabilidade, mais lenta a queda', () => {
    for (let t = 1; t < 60; t++) assert.ok(retrievability(t, 20) > retrievability(t, 5));
  });
});

describe('estabilidade inicial', () => {
  it('erro e acerto duvidoso começam menores que acerto seguro', () => {
    assert.equal(initialStability(true, 'certeza'), 3);
    assert.equal(initialStability(true, null), 3);
    assert.equal(initialStability(true, 'duvida'), 2);
    assert.equal(initialStability(true, 'chute'), 1);
    assert.equal(initialStability(false, 'certeza'), 1);
  });
});

describe('atualização após revisão', () => {
  it('revisão pontual com acerto dobra a estabilidade', () => {
    assert.ok(Math.abs(next({ elapsedDays: 10 }).stability - 20) < 1e-9);
  });
  it('erro reduz a estabilidade (com piso) e conta uma recaída', () => {
    const r = next({ correct: false });
    assert.ok(Math.abs(r.stability - 3) < 1e-9);
    assert.equal(r.lapses, 1);
    assert.equal(next({ correct: false, stability: 2 }).stability, SRS.fail.minStability);
  });
  it('efeito de espaçamento: acertar com MAIS esquecimento fortalece mais', () => {
    let last = 0;
    for (const t of [1, 3, 6, 10, 15, 25]) {
      const s = next({ elapsedDays: t }).stability;
      assert.ok(s >= last, `t=${t}`);
      last = s;
    }
    assert.ok(next({ elapsedDays: 1 }).stability < next({ elapsedDays: 10 }).stability);
    assert.ok(next({ elapsedDays: 1 }).stability > 10); // acertar sempre ajuda um pouco
  });
  it('o ganho tem teto (não explode ao revisar muito atrasado)', () => {
    assert.equal(next({ elapsedDays: 400 }).stability, next({ elapsedDays: 4000 }).stability);
    assert.ok(next({ elapsedDays: 4000 }).stability <= 10 * (1 + SRS.growth.relGainMax) + 1e-9);
  });
  it('acerto duvidoso cresce menos; chute menos ainda', () => {
    const [certo, duvida, chute] = [next(), next({ confidence: 'duvida' }), next({ confidence: 'chute' })].map((x) => x.stability);
    assert.ok(certo! > duvida! && duvida! > chute!);
    assert.ok(chute! > 10); // ainda assim não encolhe
  });
  it('questão difícil e recaídas anteriores diminuem o crescimento', () => {
    assert.ok(next({ difficulty: 'facil' }).stability > next().stability);
    assert.ok(next({ difficulty: 'dificil' }).stability < next().stability);
    assert.ok(next({ lapses: 2 }).stability < next({ lapses: 0 }).stability);
    assert.equal(next({ lapses: 5 }).stability, next({ lapses: 50 }).stability); // limite da penalidade
  });
  it('propriedade: acerto nunca reduz e erro nunca aumenta a estabilidade', () => {
    for (const stability of [1, 2.5, 7, 30, 120]) for (const elapsedDays of [1, 2, 5, 20, 90]) {
      for (const difficulty of ['facil', 'medio', 'dificil'] as const) for (const lapses of [0, 1, 4]) {
        assert.ok(next({ stability, elapsedDays, difficulty, lapses }).stability >= stability);
        assert.ok(next({ stability, elapsedDays, difficulty, lapses, correct: false }).stability <= stability);
      }
    }
  });
});

describe('intervalo', () => {
  it('com meta 90% e multiplicador 1, é a estabilidade arredondada; mínimo 1 dia', () => {
    assert.equal(intervalFor(7.4), 7);
    assert.equal(intervalFor(0.2), 1);
  });
  it('cresce com a estabilidade e com o multiplicador; tem teto', () => {
    for (let s = 1; s < 200; s++) assert.ok(intervalFor(s + 1) >= intervalFor(s));
    assert.ok(intervalFor(10, 1.5) > intervalFor(10, 1));
    assert.ok(intervalFor(10, 0.5) < intervalFor(10, 1));
    assert.equal(intervalFor(10_000), SRS.maxIntervalDays);
  });
  it('meta de retenção mais alta encurta o intervalo', () => {
    assert.ok(intervalFor(10, 1, { ...SRS, targetRetention: 0.95 }) < intervalFor(10, 1, SRS));
  });
});

/** Aluno sintético: sua estabilidade REAL é `f` vezes a que o modelo supõe. */
function simulate(f: number, personalize: boolean, seed = 1) {
  let s = seed;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
  const items = Array.from({ length: 80 }, () => ({ stability: 3, lapses: 0, last: 0, due: 3 }));
  const obs: Observation[] = [];
  let lateSum = 0, lateN = 0, multiplier = 1;
  for (let day = 1; day <= 240; day++) {
    for (const it of items) {
      if (it.due > day) continue;
      const elapsed = day - it.last;
      const trueR = Math.pow(0.9, elapsed / (f * it.stability));
      const correct = rnd() < 0.25 + 0.75 * trueR;
      if (day > 120) { lateSum += trueR; lateN++; }
      obs.push({ elapsedDays: elapsed, stabilityBefore: it.stability, correct });
      const ns = nextState({ stability: it.stability, lapses: it.lapses, elapsedDays: elapsed, correct, confidence: null, difficulty: 'medio' });
      if (personalize) multiplier = estimateMultiplier(obs).multiplier;
      it.stability = ns.stability; it.lapses = ns.lapses; it.last = day;
      it.due = day + intervalFor(ns.stability, personalize ? multiplier : 1);
    }
  }
  return { retention: lateSum / lateN, multiplier, reviews: lateN };
}

describe('alunos sintéticos (valida o ALGORITMO contra alunos simulados, não contra pessoas)', () => {
  const SEEDS = [1, 2, 3, 4];
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const run = (f: number, personalize: boolean) => SEEDS.map((sd) => simulate(f, personalize, sd));

  it('quem esquece mais rápido que o modelo supõe: personalizar aproxima a retenção da meta', () => {
    const fixed = avg(run(0.6, false).map((r) => r.retention));
    const adaptive = run(0.6, true);
    const ret = avg(adaptive.map((r) => r.retention));
    assert.ok(Math.abs(ret - 0.9) < Math.abs(fixed - 0.9), `${ret} vs ${fixed}`);
    assert.ok(Math.abs(ret - 0.9) < 0.03, String(ret));
    assert.ok(avg(adaptive.map((r) => r.multiplier)) < 0.85);
  });

  it('quem retém melhor: personalizar encurta o trabalho (menos revisões) e aproxima da meta', () => {
    const fixed = run(1.8, false);
    const adaptive = run(1.8, true);
    const ret = (rs: typeof fixed) => avg(rs.map((r) => r.retention));
    assert.ok(Math.abs(ret(adaptive) - 0.9) < Math.abs(ret(fixed) - 0.9), `${ret(adaptive)} vs ${ret(fixed)}`);
    assert.ok(avg(adaptive.map((r) => r.multiplier)) > 1.1);
    assert.ok(avg(adaptive.map((r) => r.reviews)) < avg(fixed.map((r) => r.reviews)), 'menos revisões');
    // Limitação conhecida e aceita: a estimativa SUBESTIMA quem retém muito bem (verdade 1,8, estimado ~1,2),
    // sempre para o lado seguro (revisões a mais, nunca a menos). Ver docs/pedagogia.md.
    assert.ok(avg(adaptive.map((r) => r.multiplier)) < 1.8);
  });

  it('quem é como o modelo supõe: a personalização não atrapalha', () => {
    const adaptive = run(1, true);
    const m = avg(adaptive.map((r) => r.multiplier));
    assert.ok(m >= 0.75 && m <= 1.3, String(m));
    assert.ok(Math.abs(avg(adaptive.map((r) => r.retention)) - 0.9) < 0.03);
  });

  it('é determinista para a mesma semente', () => {
    assert.deepEqual(simulate(0.6, true, 5), simulate(0.6, true, 5));
  });
});

describe('estimativa do multiplicador individual', () => {
  const obs = (n: number, correct: boolean): Observation[] => Array.from({ length: n }, () => ({ elapsedDays: 10, stabilityBefore: 10, correct }));
  it('com poucas observações não personaliza', () => {
    assert.deepEqual(estimateMultiplier(obs(SRS.calibration.minObservations - 1, false)), { multiplier: 1, observations: 19, active: false });
  });
  it('fica sempre dentro dos limites, mesmo com dados extremos', () => {
    for (const correct of [true, false]) {
      const m = estimateMultiplier(obs(500, correct)).multiplier;
      assert.ok(m >= SRS.calibration.minMultiplier && m <= SRS.calibration.maxMultiplier);
    }
  });
  it('só erros puxam para baixo; só acertos puxam para cima', () => {
    assert.ok(estimateMultiplier(obs(100, false)).multiplier < 1);
    assert.ok(estimateMultiplier(obs(100, true)).multiplier > 1);
  });
  it('encolhimento: com a mesma proporção, mais evidência move mais o multiplicador', () => {
    const mix = (n: number): Observation[] => Array.from({ length: n }, (_, i) => ({ elapsedDays: 10, stabilityBefore: 10, correct: i % 4 !== 0 }));
    const dev = (n: number) => Math.abs(Math.log(estimateMultiplier(mix(n)).multiplier));
    assert.ok(dev(400) >= dev(24));
  });
});
