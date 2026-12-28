import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hasMarkup, splitAtImage } from '../src/shared/question-text';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { validateQuestionData } from '../src/server/modules/cms/validate';

describe('texto de questão', () => {
  it('detecta formatação sem confundir dinheiro, contas e porcentagem', () => {
    for (const t of ['Cinco cadernos custam R$ 40,00. E US$ 3?', '20 + 5x = 10x, logo x = 4', '8 × 8 = 64 (ou 90 ÷ 0,20)', 'Em 2020, 3. é ordinal?', '']) assert.equal(hasMarkup(t), false, t);
    for (const t of ['$x^2$', 'R$ 5 e $x$', '**a**', 'a\nb', '| a |', '- item', '1. item', 'x_1', '`c`', '[imagem]', '<b>', 'a &amp; b', '# t']) assert.equal(hasMarkup(t), true, t);
  });
  it('separa no lugar da imagem; sem marca, ela vem depois', () => {
    assert.deepEqual(splitAtImage('antes\n\n  [Imagem] \n\ndepois'), { before: 'antes', after: 'depois' }); assert.deepEqual(splitAtImage('só texto'), { before: 'só texto', after: '' });
    assert.deepEqual(splitAtImage('cita [imagem] no meio'), { before: 'cita [imagem] no meio', after: '' }); assert.deepEqual(splitAtImage('[imagem]\npergunta'), { before: '', after: 'pergunta' });
  });
  it('publicação: marca exige imagem e só uma vez', () => {
    const q = { lessonId: 1, prompt: 'a\n[imagem]\nb', explanation: 'e', difficulty: 'facil', source: 's', options: ['1', '2', '3', '4'], correct: 0 };
    const f = (x: object) => { const r = validateQuestionData({ ...q, ...x }); return r.ok ? [] : r.problems.map((p) => p.field); };
    assert.deepEqual(f({}), ['mediaId']); assert.deepEqual(f({ mediaId: 3 }), []); assert.deepEqual(f({ mediaId: 3, prompt: '[imagem]\n[imagem]' }), ['prompt']); assert.deepEqual(f({ prompt: 'sem' }), []); assert.deepEqual(f({ prompt: 'sem', mediaId: 0 }), ['mediaId']);
  });
  it('migração 0018: revisões de questão ganham mediaId nulo; as outras não mudam', () => {
    const db = openDb(':memory:'); migrate(db, migrations.filter((m) => m.id < '0018'));
    db.exec(`INSERT INTO cms_revisions (entity_type, status, data) VALUES ('question', 'draft', '{"prompt":"x"}'), ('lesson', 'draft', '{"title":"y"}')`); migrate(db);
    assert.deepEqual((db.prepare('SELECT data FROM cms_revisions ORDER BY id').all() as any[]).map((r) => JSON.parse(r.data)), [{ prompt: 'x', mediaId: null }, { title: 'y' }]); db.close();
  });
});
