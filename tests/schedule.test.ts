import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays } from '../src/server/lib/time';
import { computeStreak } from '../src/server/modules/study/streak';

/** Só os campos básicos (as folgas têm testes próprios abaixo). */
const base = (days: Iterable<string>, today: string) => { const { current, longest, activeToday } = computeStreak(days, today); return { current, longest, activeToday }; };

describe('computeStreak', () => {
  const T = '2026-11-26';
  it('sem dias: zero', () => assert.deepEqual(base([], T), { current: 0, longest: 0, activeToday: false }));

  it('sequência até hoje', () => {
    assert.deepEqual(base(['2026-11-24', '2026-11-25', T], T), { current: 3, longest: 3, activeToday: true });
  });

  it('segue viva se o último estudo foi ontem (ainda dá tempo hoje)', () => {
    assert.deepEqual(base(['2026-11-24', '2026-11-25'], T), { current: 2, longest: 2, activeToday: false });
  });

  it('quebra se passou um dia inteiro sem estudar, mas preserva o recorde', () => {
    assert.deepEqual(base(['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-24'], T), {
      current: 0, longest: 3, activeToday: false,
    });
  });

  it('um buraco separa sequências; vale a atual', () => {
    assert.equal(computeStreak(['2026-11-22', '2026-11-24', '2026-11-25', T], T).current, 3);
  });

  it('atravessa virada de mês, de ano e ano bissexto', () => {
    assert.equal(computeStreak(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01').current, 3);
    assert.equal(computeStreak(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01').current, 3);
  });

  it('ignora datas futuras e duplicadas', () => {
    assert.deepEqual(base(['2026-11-27', '2026-11-28', T, T], T), { current: 1, longest: 1, activeToday: true });
  });

  it('propriedade: bate com uma simulação independente (dia a dia) em 800 históricos aleatórios, com folgas', () => {
    let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32; const today = '2026-03-10'; let used = 0; let maxed = 0;
    for (let i = 0; i < 800; i++) {
      const p = [0.6, 0.85, 0.95][i % 3]!; const days = new Set<string>(); for (let d = 0; d < 60; d++) if (rnd() < p) days.add(addDays(today, -d));
      // Referência: percorre o calendário um dia de cada vez, como um aluno viveria a regra.
      let cur = 0, best = 0, stock = 0; let covered: string[] = [];
      for (let d = addDays(today, -70); d <= today; d = addDays(d, 1)) {
        if (days.has(d)) { cur++; best = Math.max(best, cur); if (cur % 7 === 0 && stock < 2) stock++; } else if (d !== today && cur > 0) { if (stock > 0) { stock--; covered.push(d); } else { cur = 0; covered = []; } }
      }
      const got = computeStreak(days, today); used += got.frozen.length; if (got.freezes === 2) maxed++;
      assert.deepEqual([got.current, got.longest, got.activeToday, got.freezes, got.frozen], [cur, best, days.has(today), stock, covered], [...days].sort().join());
    }
    assert.ok(used > 200 && maxed > 50, `o sorteio precisa exercitar folgas (${used} usadas, ${maxed} no máximo)`);
  });
});

describe('folga (protege um dia sem estudo)', () => {
  const T = '2026-11-26'; /** n dias seguidos terminando `ago` dias antes de T */
  const run = (n: number, ago: number) => Array.from({ length: n }, (_, i) => addDays(T, -ago - i));
  const f = (days: string[], today = T) => { const s = computeStreak(days, today); return [s.current, s.freezes, s.daysToNextFreeze, s.frozen] as const; };
  it('ganha no 7º dia seguido; guarda no máximo 2', () => {
    assert.deepEqual(f([]), [0, 0, 7, []]); assert.deepEqual(f(run(6, 0)), [6, 0, 1, []]); assert.deepEqual(f(run(7, 0)), [7, 1, 7, []]);
    assert.deepEqual(f(run(13, 0)), [13, 1, 1, []]); assert.deepEqual(f(run(14, 0)), [14, 2, null, []]); assert.deepEqual(f(run(28, 0)), [28, 2, null, []]);
  });
  it('perder 1 dia gasta 1 folga: a sequência segue, sem somar o dia coberto', () => {
    assert.deepEqual(f(run(7, 2)), [7, 0, 7, ['2026-11-25']], 'ontem sem estudo');
    assert.deepEqual(f([...run(7, 2), T]), [8, 0, 6, ['2026-11-25']], 'voltou hoje');
  });
  it('hoje nunca gasta folga antes de acabar', () => assert.deepEqual(f(run(7, 1)), [7, 1, 7, []]));
  it('sem folga, um dia perdido encerra; com 2 folgas, 2 dias perdidos são cobertos e 3 não', () => {
    assert.deepEqual(f(run(6, 2)), [0, 0, 7, []]);
    assert.deepEqual(f(run(14, 3)), [14, 0, 7, ['2026-11-24', '2026-11-25']]); assert.deepEqual(f(run(14, 4)), [0, 0, 7, []]);
  });
  it('depois de encerrada, recomeça do zero e o recorde fica', () => { const s = computeStreak([...run(14, 10), ...run(3, 0)], T); assert.deepEqual([s.current, s.longest, s.freezes, s.frozen], [3, 14, 0, []]); });
});
