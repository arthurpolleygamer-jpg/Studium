import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RANKS, levelForXp, summarize, xpForLevel } from '../src/server/modules/xp/levels';

describe('níveis', () => {
  it('xpForLevel segue 50·n·(n−1)', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(xpForLevel), [0, 100, 300, 600, 1000, 1500]);
  });

  it('levelForXp nas fronteiras exatas', () => {
    const cases: [number, number][] = [
      [0, 1], [1, 1], [99, 1], [100, 2], [299, 2], [300, 3], [599, 3], [600, 4], [999, 4], [1000, 5],
    ];
    for (const [xp, level] of cases) assert.equal(levelForXp(xp), level, `xp ${xp}`);
  });

  it('é consistente em toda a faixa (propriedade): xpForLevel(n) ≤ xp < xpForLevel(n+1)', () => {
    for (let xp = 0; xp <= 30_000; xp++) {
      const n = levelForXp(xp);
      assert.ok(xpForLevel(n) <= xp && xp < xpForLevel(n + 1), `falhou em xp=${xp} nível=${n}`);
    }
    const big = levelForXp(10_000_000);
    assert.ok(xpForLevel(big) <= 10_000_000 && 10_000_000 < xpForLevel(big + 1));
  });

  it('é monotônico (nunca diminui ao ganhar XP)', () => {
    let last = 1;
    for (let xp = 0; xp < 5000; xp += 7) {
      const n = levelForXp(xp);
      assert.ok(n >= last);
      last = n;
    }
  });

  it('rejeita XP inválido', () => {
    assert.throws(() => levelForXp(-1), RangeError);
    assert.throws(() => levelForXp(Number.NaN), RangeError);
  });
});

describe('summarize (nível e patente)', () => {
  it('usuário novo', () => {
    assert.deepEqual(summarize(0), {
      totalXp: 0, level: 1, xpIntoLevel: 0, xpForNextLevel: 100,
      rank: 'Aspirante', nextRank: { name: 'Explorador', xpNeeded: 500 },
    });
  });

  it('meio de um nível', () => {
    const s = summarize(450);
    assert.equal(s.level, 3); // 300 ≤ 450 < 600
    assert.equal(s.xpIntoLevel, 150);
    assert.equal(s.xpForNextLevel, 300);
    assert.equal(s.rank, 'Aspirante');
    assert.deepEqual(s.nextRank, { name: 'Explorador', xpNeeded: 50 });
  });

  it('patentes nas fronteiras', () => {
    const rankAt = (xp: number) => summarize(xp).rank;
    assert.equal(rankAt(499), 'Aspirante');
    assert.equal(rankAt(500), 'Explorador');
    assert.equal(rankAt(1499), 'Explorador');
    assert.equal(rankAt(1500), 'Navegador');
    assert.equal(rankAt(3999), 'Navegador');
    assert.equal(rankAt(4000), 'Cartógrafo');
    assert.equal(rankAt(9000), 'Mestre');
  });

  it('patente máxima não tem próxima', () => {
    assert.equal(summarize(50_000).nextRank, null);
    assert.equal(RANKS.at(-1)!.name, 'Mestre');
  });
});
