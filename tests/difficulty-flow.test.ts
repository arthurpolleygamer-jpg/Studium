/** Dificuldade autoral: valores aceitos, padrão e conversão no pacote e no CSV (Issue #20). Sem banco. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateQuestionData } from '../src/server/modules/cms/validate';
import { checkPackage } from '../src/server/modules/packages/check';
import { questionDraft } from '../src/server/modules/packages/convert';
import { openPackage } from '../src/server/modules/packages/reader';
import { pack, question } from './pack-builder';

const draftOf = async (o: Record<string, unknown>, drop = false) => {
  const q = question('q1', null, o); if (drop) delete q.difficulty;
  const c = checkPackage(await openPackage(await pack({ questions: [q] })));
  const it = c.items.find((i) => i.contentId === 'q1')!;
  return { errors: c.problems.filter((p) => p.severity === 'error'), draft: it.data ? questionDraft(it.data as never, 'Curso') : null };
};

describe('dificuldade autoral: pacote → banco', () => {
  it('basic/intermediate/advanced viram facil/medio/dificil', async () => {
    for (const [pkg, db] of [['basic', 'facil'], ['intermediate', 'medio'], ['advanced', 'dificil']] as const) {
      const r = await draftOf({ difficulty: pkg });
      assert.deepEqual(r.errors, [], pkg); assert.equal(r.draft?.difficulty, db, pkg);
    }
  });
  it('sem o campo, o padrão do formato é intermediate (medio)', async () => {
    const r = await draftOf({}, true); assert.deepEqual(r.errors, []); assert.equal(r.draft?.difficulty, 'medio');
  });
  it('valor fora da lista (inclusive os nomes do banco) é recusado no pacote', async () => {
    for (const v of ['facil', 'easy', 'hard', '', 3, null]) {
      const r = await draftOf({ difficulty: v }); assert.ok(r.errors.length > 0, String(v)); assert.equal(r.draft, null, String(v));
    }
  });
});

describe('dificuldade autoral: CMS', () => {
  const ok = { lessonId: 1, prompt: 'Quanto é 2+2?', explanation: 'Soma simples.', source: 'autoral', options: ['3', '4', '5', '6'], correct: 1 };
  it('aceita só facil, medio e dificil; não há padrão nem versão em inglês', () => {
    for (const d of ['facil', 'medio', 'dificil']) assert.equal(validateQuestionData({ ...ok, difficulty: d }).ok, true, d);
    for (const d of [undefined, 'basic', 'Fácil', 'médio', '']) assert.equal(validateQuestionData({ ...ok, difficulty: d }).ok, false, String(d));
  });
});
