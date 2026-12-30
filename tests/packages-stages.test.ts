/** Aviso das seis etapas da aula: só orientação. Nunca bloqueia, nunca altera o conteúdo. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkPackage } from '../src/server/modules/packages/check';
import { lessonDraft } from '../src/server/modules/packages/convert';
import { openPackage } from '../src/server/modules/packages/reader';
import { lessonStages } from '../src/server/modules/packages/stages';
import { lesson, pack, question, type Spec } from './pack-builder';

const check = async (s: Spec = {}) => checkPackage(await openPackage(await pack(s)));
const blk = (id: string, type: string, data: unknown = {}) => ({ block_id: id, type, data });
const para = (id: string, text = 'Texto da aula.') => blk(id, 'paragraph', { text });
const lessonItem = (c: Awaited<ReturnType<typeof check>>) => c.items.find((i) => i.contentId === 'l1')!;
const advice = (c: Awaited<ReturnType<typeof check>>) => lessonItem(c).problems.filter((p) => p.code === 'lesson_stages');

const full = [
  blk('h', 'heading', { text: 'Porcentagem', level: 2 }), para('e1', 'Porcentagem compara uma parte com cem.'), blk('ex', 'example', { body: 'Resolva 10% de 50.' }),
  blk('q1', 'question_reference', { question_id: 'q1' }), blk('as', 'assessment_reference', { assessment_id: 'a1' }), blk('fim', 'callout', { variant: 'tip', body: 'Revise: parte sobre cem.' }),
];

describe('aula: aviso das seis etapas (não bloqueante)', () => {
  it('aula completa não recebe aviso', async () => {
    const c = await check({ lessons: [lesson('l1', { blocks: full })] });
    assert.deepEqual(advice(c), []); assert.equal(c.ok, true); assert.equal(lessonItem(c).valid, true);
  });

  it('aula parcial lista só as etapas ausentes', async () => {
    const c = await check({ lessons: [lesson('l1', { blocks: [para('a'), para('b'), blk('ex', 'example', { body: 'Exemplo.' })] })], questions: [] });
    const [w] = advice(c); assert.equal(w?.severity, 'warning'); assert.equal(w?.scope, 'item');
    assert.match(w!.message, /prática guiada, desafio, consolidação/); assert.doesNotMatch(w!.message, /introdução|explicação|demonstração/);
  });

  it('aula legada (um parágrafo) importa normalmente, com aviso', async () => {
    const c = await check({ questions: [] }); const i = lessonItem(c);
    assert.equal(c.ok, true); assert.equal(i.valid, true); assert.equal(advice(c).length, 1); assert.match(advice(c)[0]!.message, /nada foi alterado nem bloqueado/);
  });

  it('etapas distribuídas fora dos blocos: atividade e questão ligadas por lesson_id contam', async () => {
    const act = { content_id: 'at', content_type: 'activity', content_version: '1.0.0', title: 'Atividade', description: 'Praticar.', lesson_id: 'l1', question_ids: ['q1'] };
    const c = await check({ lessons: [lesson('l1', { blocks: [para('a'), para('b')] })], questions: [question('q1', 'l1', { difficulty: 'advanced' })], files: { 'activities/at.json': act } });
    assert.doesNotMatch(advice(c)[0]!.message, /prática guiada|desafio/);
  });

  it('bloco desconhecido: não é classificado, aula continua válida e o dado original fica guardado', async () => {
    const c = await check({ lessons: [lesson('l1', { blocks: [para('a'), { block_id: 'x', type: 'hologram', data: { x: 1 } }] })], questions: [] }); const i = lessonItem(c);
    assert.equal(i.valid, true); assert.equal(c.ok, true); assert.ok(i.problems.some((p) => p.code === 'unknown_block'));
    assert.match(advice(c)[0]!.message, /1 bloco\(s\) de tipo desconhecido não foram classificados/);
    assert.deepEqual((i.source as any).blocks[1].data, { x: 1 });
  });

  it('o aviso não muda conteúdo, impressão nem rascunho: aula igual com e sem aviso', async () => {
    const withAdvice = lessonItem(await check({ lessons: [lesson('l1')], questions: [] }));
    const sameLesson = lessonItem(await check({ lessons: [lesson('l1', { blocks: full })] }));
    assert.ok(withAdvice.problems.some((p) => p.code === 'lesson_stages')); assert.equal(sameLesson.problems.some((p) => p.code === 'lesson_stages'), false);
    const again = lessonItem(await check({ lessons: [lesson('l1')], questions: [] })); assert.equal(again.hash, withAdvice.hash); assert.deepEqual(again.source, withAdvice.source);
    assert.deepEqual(lessonDraft(withAdvice.data as any), lessonDraft(again.data as any));
    assert.deepEqual(withAdvice.source, lesson('l1'));
  });

  it('aula inválida não ganha aviso de etapas (o erro é o que importa)', async () => {
    const c = await check({ lessons: [lesson('l1', { blocks: [blk('h', 'heading', { text: '' })] })] });
    assert.equal(lessonItem(c).valid, false); assert.deepEqual(advice(c), []);
  });

  it('lessonStages: funções puras, ordem fixa das etapas', () => {
    const r = lessonStages([{ block_id: 'a', type: 'heading', data: { text: 'x' } } as any]);
    assert.deepEqual(r.found, ['introducao']); assert.deepEqual(r.missing, ['explicacao', 'demonstracao', 'pratica', 'desafio', 'consolidacao']);
  });
});
