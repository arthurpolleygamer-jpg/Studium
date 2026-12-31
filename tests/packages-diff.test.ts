/** Diff da prévia de pacote: cobertura de mídia, atividade, avaliação e listas; determinismo e nenhum "igual" falso. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffDraft, MAX_CHANGES } from '../src/server/modules/packages/plan';

const blk = (o: Record<string, unknown> = {}) => ({ kind: 'text', body: 'a', mediaId: null, ...o });
const lessonCur = (blocks: any[], o: any = {}) => ({ title: 'T', summary: 'S', xpReward: 10, blocks, ...o });
const lessonNext = (blocks: any[], o: any = {}) => ({ title: 'T', summary: 'S', xpReward: 10, blocks, ...o });
const img = (o: any = {}) => ({ kind: 'image', body: 'legenda', image: 'media/a.png', alt: 'alt', ...o });
const qCur = (o: any = {}) => ({ prompt: 'p', explanation: 'e', options: ['1', '2', '3', '4'], correct: 1, difficulty: 'facil', source: 's', origin: 'authorial', year: null, mediaId: null, ...o });
const qNext = (o: any = {}) => ({ prompt: 'p', explanation: 'e', options: ['1', '2', '3', '4'], correct: 1, difficulty: 'facil', source: 's', origin: 'authorial', year: null, image: null, ...o });

describe('diff de pacote: cobertura', () => {
  it('conteúdo inalterado não gera mudanças, em cada tipo', () => {
    assert.deepEqual(diffDraft('lesson', lessonCur([blk()]), lessonNext([{ kind: 'text', body: 'a' }]), null), []);
    assert.deepEqual(diffDraft('lesson', lessonCur([blk({ kind: 'image', body: 'legenda', mediaId: 7 })]), lessonNext([img()]), lessonNext([img()])), []);
    assert.deepEqual(diffDraft('question', qCur({ mediaId: 3 }), qNext({ image: { path: 'm/a.png', alt: 'x' } }), qNext({ image: { path: 'm/a.png', alt: 'x' } })), []);
    assert.deepEqual(diffDraft('activity', lessonCur([blk()], { sharedQuestionIds: [1, 2] }), lessonNext([{ kind: 'text', body: 'a' }], { questionRefs: ['q1', 'q2'], after: 'l1' }), lessonNext([{ kind: 'text', body: 'a' }], { questionRefs: ['q1', 'q2'], after: 'l1' })), []);
    assert.deepEqual(diffDraft('assessment', { title: 'P', description: 'D', durationMinutes: 30, questionIds: [1, 2] }, { title: 'P', description: 'D', durationMinutes: 30, questionRefs: ['q1', 'q2'] }, { questionRefs: ['q1', 'q2'] }), []);
  });
  it('imagem de bloco: arquivo trocado, alt mudou; sem referência, "não foi possível comparar" (nunca igual)', () => {
    const cur = lessonCur([blk({ kind: 'image', body: 'legenda', mediaId: 7 })]); const was = lessonNext([img()]);
    assert.deepEqual(diffDraft('lesson', cur, lessonNext([img({ image: 'media/b.png' })]), was), ['Bloco 1 (imagem): arquivo trocado']);
    assert.deepEqual(diffDraft('lesson', cur, lessonNext([img({ alt: 'outro' })]), was), ['Bloco 1 (imagem): texto alternativo mudou']);
    assert.deepEqual(diffDraft('lesson', cur, lessonNext([img({ body: 'outra' })]), was), ['Bloco 1 (imagem): legenda/texto mudou']);
    assert.deepEqual(diffDraft('lesson', cur, lessonNext([img()]), null), ['Bloco 1 (imagem): não foi possível comparar a mídia']);
  });
  it('áudio e animação', () => {
    const a = (o: any = {}) => ({ kind: 'audio', body: 't', title: 'Faixa', audio: 'media/a.mp3', ...o }); const cur = lessonCur([blk({ kind: 'audio', body: 't' })]);
    assert.deepEqual(diffDraft('lesson', cur, lessonNext([a({ title: 'Outra' })]), lessonNext([a()])), ['Bloco 1 (áudio): título mudou']);
    assert.deepEqual(diffDraft('lesson', cur, lessonNext([a({ audio: null })]), lessonNext([a()])), ['Bloco 1 (áudio): gravação mudou']);
    const an = (s: any) => ({ kind: 'animation', body: 'd', scene: s }); const c2 = lessonCur([blk({ kind: 'animation', body: 'd' })]);
    assert.deepEqual(diffDraft('lesson', c2, lessonNext([an({ steps: [1] })]), lessonNext([an({ steps: [1, 2] })])), ['Bloco 1 (animação): roteiro mudou']);
    assert.deepEqual(diffDraft('lesson', c2, lessonNext([an({ steps: [1] })]), lessonNext([an({ steps: [1] })])), []);
    assert.deepEqual(diffDraft('lesson', c2, lessonNext([an({ steps: [1] })]), null), ['Bloco 1 (animação): não foi possível comparar a mídia']);
  });
  it('bloco de mídia adicionado, removido ou com tipo trocado', () => {
    assert.deepEqual(diffDraft('lesson', lessonCur([blk()]), lessonNext([{ kind: 'text', body: 'a' }, img()]), null), ['Blocos: 1 → 2']);
    assert.deepEqual(diffDraft('lesson', lessonCur([blk(), blk({ kind: 'image' })]), lessonNext([{ kind: 'text', body: 'a' }]), null), ['Blocos: 2 → 1']);
    assert.deepEqual(diffDraft('lesson', lessonCur([blk({ kind: 'image' })]), lessonNext([{ kind: 'text', body: 'a' }]), null), ['Bloco 1: tipo mudou (imagem → texto)']);
  });
  it('imagem da questão: adicionada, removida, trocada, alt', () => {
    const x = { path: 'm/a.png', alt: 'x' };
    assert.deepEqual(diffDraft('question', qCur(), qNext({ image: x }), qNext()), ['Imagem: adicionada']);
    assert.deepEqual(diffDraft('question', qCur({ mediaId: 3 }), qNext(), qNext({ image: x })), ['Imagem: removida']);
    assert.deepEqual(diffDraft('question', qCur({ mediaId: 3 }), qNext({ image: { ...x, path: 'm/b.png' } }), qNext({ image: x })), ['Imagem: arquivo trocado']);
    assert.deepEqual(diffDraft('question', qCur({ mediaId: 3 }), qNext({ image: { ...x, alt: 'y' } }), qNext({ image: x })), ['Imagem: texto alternativo mudou']);
    assert.deepEqual(diffDraft('question', qCur({ mediaId: 3 }), qNext({ image: x }), null), ['Imagem: não foi possível comparar']);
  });
  it('questão: alternativas (quantidade e texto), origem, formato de resposta; nunca o valor', () => {
    assert.deepEqual(diffDraft('question', qCur(), qNext({ options: ['1', '2', '3', '4', '5'] })), ['Alternativas: 4 → 5']);
    assert.deepEqual(diffDraft('question', qCur(), qNext({ options: ['1', 'x', '3', '4'] })), ['Alternativas (mudou o texto)']);
    assert.deepEqual(diffDraft('question', qCur(), qNext({ origin: 'official' })), ['Origem']);
    assert.deepEqual(diffDraft('question', qCur({ interaction: { format: 'numeric', value: 1 } }), qNext({ interaction: { format: 'numeric', value: 2 } })), ['Resposta (conteúdo mudou)']);
    assert.deepEqual(diffDraft('question', qCur({ interaction: { format: 'numeric', value: 1 } }), qNext({ interaction: { format: 'true_false', value: true } })), ['Formato de resposta mudou']);
    for (const c of diffDraft('question', qCur(), qNext({ correct: 2, prompt: 'secreto 42' }))) assert.doesNotMatch(c, /secreto|42/);
  });
  it('atividade e avaliação: questões adicionadas, removidas, reordenadas; aula de origem', () => {
    const act = (refs: string[], after: string | null = 'l1') => lessonNext([{ kind: 'text', body: 'a' }], { questionRefs: refs, after }); const cur = lessonCur([blk()], { sharedQuestionIds: [1, 2] });
    assert.deepEqual(diffDraft('activity', cur, act(['q1', 'q2', 'q3']), act(['q1', 'q2'])), ['Questões da atividade: 2 → 3', 'Questões da atividade: 1 adicionada ao pacote']);
    assert.deepEqual(diffDraft('activity', cur, act(['q1']), act(['q1', 'q2'])), ['Questões da atividade: 2 → 1', 'Questões da atividade: 1 removida do pacote']);
    assert.deepEqual(diffDraft('activity', cur, act(['q1', 'q3']), act(['q1', 'q2'])), ['Questões da atividade: 1 adicionada ao pacote', 'Questões da atividade: 1 removida do pacote']);
    assert.deepEqual(diffDraft('activity', cur, act(['q2', 'q1']), act(['q1', 'q2'])), ['Questões da atividade: ordem mudou']);
    assert.deepEqual(diffDraft('activity', cur, act(['q1', 'q2'], 'l2'), act(['q1', 'q2'])), ['Aula de origem mudou']);
    assert.deepEqual(diffDraft('activity', cur, act(['q1', 'q2']), null), ['Questões da atividade: não foi possível comparar a lista']);
    const ex = { title: 'P', description: 'D', durationMinutes: 30, questionIds: [1, 2] }; const nx = (r: string[], o: any = {}) => ({ title: 'P', description: 'D', durationMinutes: 30, questionRefs: r, ...o });
    assert.deepEqual(diffDraft('assessment', ex, nx(['q1', 'q9']), { questionRefs: ['q1', 'q2'] }), ['Questões da prova: 1 adicionada ao pacote', 'Questões da prova: 1 removida do pacote']);
    assert.deepEqual(diffDraft('assessment', ex, nx(['q2', 'q1'], { durationMinutes: 45 }), { questionRefs: ['q1', 'q2'] }), ['Duração', 'Questões da prova: ordem mudou']);
  });
  it('determinístico e limitado', () => {
    const cur = lessonCur(Array.from({ length: 30 }, () => blk())); const next = lessonNext(Array.from({ length: 30 }, (_, i) => ({ kind: 'text', body: `novo ${i}` })));
    const a = diffDraft('lesson', cur, next, null); assert.deepEqual(a, diffDraft('lesson', cur, next, null)); assert.equal(a.length, MAX_CHANGES + 1); assert.match(a.at(-1)!, /^… e mais 18 mudanças$/);
  });
});
