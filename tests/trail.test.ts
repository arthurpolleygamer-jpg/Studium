import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubjectSummary } from '../src/shared/api';
import { computeTrail, findLesson, isPassing, pickNext, type LessonProgress } from '../src/server/modules/learning/trail';

let nextId = 1;
const lesson = (title: string) => ({
  id: nextId++, slug: title.toLowerCase(), title, summary: '', position: 1, questionCount: 4, xpReward: 20, required: true,
});
const ref = (t: { id: number; slug: string; name: string }) => ({ id: t.id, slug: t.slug, name: t.name });
const topic = (slug: string, lessons: string[], ...before: { id: number; slug: string; name: string }[]) => ({
  id: nextId++, unit: null, slug, name: slug.toUpperCase(), description: '', position: 1, prerequisites: before.map(ref),
  lessons: lessons.map(lesson),
});

/** Disciplina X: A(2 lições) → B(2) → C(1). Disciplina Y: D(1) independente. */
function fixture() {
  nextId = 1;
  const A = topic('a', ['a1', 'a2']);
  const B = topic('b', ['b1', 'b2'], A);
  const C = topic('c', ['c1'], B);
  const D = topic('d', ['d1']);
  const catalog: SubjectSummary[] = [
    { id: 100, slug: 'x', name: 'X', position: 1, area: null, topics: [A, B, C] },
    { id: 101, slug: 'y', name: 'Y', position: 2, area: null, topics: [D] },
  ];
  const id = (t: typeof A, i: number) => t.lessons[i]!.id;
  return { catalog, A, B, C, D, id };
}

const done = (best = 100): LessonProgress => ({ bestPercent: best, completed: true });
const tried = (best: number): LessonProgress => ({ bestPercent: best, completed: false });

const statuses = (trail: ReturnType<typeof computeTrail>) =>
  Object.fromEntries(trail.flatMap((s) => s.topics.map((t) => [t.slug, t.status])));
const lessonStatuses = (trail: ReturnType<typeof computeTrail>, slug: string) =>
  trail.flatMap((s) => s.topics).find((t) => t.slug === slug)!.lessons.map((l) => l.status);

describe('conteúdo novo no meio da trilha', () => {
  it('não tranca o que o aluno já começou; o que ele não começou segue a ordem nova', () => {
    const { catalog, A, B, C, id } = fixture(); const done = { bestPercent: 100, completed: true }; const progress = new Map([[id(A, 0), done], [id(A, 1), done], [id(B, 0), done]]);
    const novo = topic('novo', ['n1']); const withNew = [{ ...catalog[0]!, topics: [novo, { ...A, prerequisites: [ref(novo)] }, B, C] }]; const t = computeTrail(withNew, progress)[0]!.topics;
    assert.deepEqual(t.map((x) => [x.slug, x.status]), [['novo', 'available'], ['a', 'mastered'], ['b', 'in_progress'], ['c', 'locked']]); assert.equal(t[2]!.lessons[1]!.status, 'available', 'continua de onde parou');
    const longer = [{ ...catalog[0]!, topics: [{ ...A, lessons: [...A.lessons, topic('x', ['a3']).lessons[0]!] }, B, C] }]; const l = computeTrail(longer, progress)[0]!.topics; assert.deepEqual(l.map((x) => x.status), ['in_progress', 'in_progress', 'locked'], 'lição nova em tópico dominado não tranca o seguinte já começado');
  });
});

describe('isPassing', () => {
  it('aprova a partir de 70%', () => {
    assert.equal(isPassing(3, 4), true); // 75%
    assert.equal(isPassing(2, 4), false); // 50%
    assert.equal(isPassing(7, 10), true); // exatamente 70%
    assert.equal(isPassing(69, 100), false);
    assert.equal(isPassing(4, 4), true);
    assert.equal(isPassing(0, 0), false);
  });
});

describe('computeTrail', () => {
  it('sem progresso: só a primeira lição do primeiro tópico de cada disciplina está disponível', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map());
    assert.deepEqual(statuses(trail), { a: 'available', b: 'locked', c: 'locked', d: 'available' });
    assert.deepEqual(lessonStatuses(trail, 'a'), ['available', 'locked']);
    assert.deepEqual(lessonStatuses(trail, 'b'), ['locked', 'locked']);
    assert.deepEqual(lessonStatuses(trail, 'd'), ['available']);
  });

  it('concluir a primeira lição libera a segunda e marca o tópico em progresso', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map([[f.id(f.A, 0), done(75)]]));
    assert.equal(statuses(trail).a, 'in_progress');
    assert.deepEqual(lessonStatuses(trail, 'a'), ['completed', 'available']);
    assert.equal(statuses(trail).b, 'locked');
    const l = trail[0]!.topics[0]!;
    assert.equal(l.completedLessons, 1);
    assert.equal(l.totalLessons, 2);
    assert.equal(l.lessons[0]!.bestPercent, 75);
  });

  it('dominar o tópico libera o seguinte (apenas o seguinte)', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map([[f.id(f.A, 0), done()], [f.id(f.A, 1), done()]]));
    assert.deepEqual(statuses(trail), { a: 'mastered', b: 'available', c: 'locked', d: 'available' });
    assert.deepEqual(lessonStatuses(trail, 'b'), ['available', 'locked']);
  });

  it('tentativa reprovada não conclui nem libera a próxima, mas guarda a melhor nota', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map([[f.id(f.A, 0), tried(50)]]));
    assert.deepEqual(lessonStatuses(trail, 'a'), ['available', 'locked']);
    assert.equal(trail[0]!.topics[0]!.lessons[0]!.bestPercent, 50);
    assert.equal(statuses(trail).a, 'available'); // ninguém concluiu: ainda não está "em progresso"
  });

  it('dados inconsistentes (lição 2 concluída sem a 1) não liberam nada fora de ordem', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map([[f.id(f.A, 1), done()]]));
    assert.deepEqual(lessonStatuses(trail, 'a'), ['available', 'completed']);
    assert.equal(statuses(trail).a, 'in_progress');
    assert.equal(statuses(trail).b, 'locked');
  });

  it('pré-requisito vale só dentro da disciplina (progresso em Y não libera X)', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map([[f.id(f.D, 0), done()]]));
    assert.equal(statuses(trail).d, 'mastered');
    assert.equal(statuses(trail).b, 'locked');
  });

  it('tudo concluído: todos dominados e nenhuma lição disponível', () => {
    const f = fixture();
    const all = new Map(f.catalog.flatMap((s) => s.topics.flatMap((t) => t.lessons.map((l) => [l.id, done()] as const))));
    const trail = computeTrail(f.catalog, all);
    assert.deepEqual(statuses(trail), { a: 'mastered', b: 'mastered', c: 'mastered', d: 'mastered' });
    assert.equal(pickNext(trail), null);
  });
});

describe('pickNext', () => {
  it('sem progresso, sugere a primeira lição do primeiro tópico', () => {
    const f = fixture();
    const next = pickNext(computeTrail(f.catalog, new Map()));
    assert.equal(next?.lessonTitle, 'a1');
    assert.equal(next?.subjectName, 'X');
  });

  it('prefere continuar um tópico já iniciado em vez de abrir um novo', () => {
    const f = fixture();
    // D (disciplina 2) foi iniciado em parte? D tem 1 lição, então usamos A: concluiu a1.
    // Ainda assim D1 está disponível; a sugestão deve ser a2 (continuar), não d1.
    const trail = computeTrail(f.catalog, new Map([[f.id(f.A, 0), done()]]));
    assert.equal(pickNext(trail)?.lessonTitle, 'a2');
  });

  it('segue para o próximo tópico liberado quando o atual termina', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map([[f.id(f.A, 0), done()], [f.id(f.A, 1), done()]]));
    assert.equal(pickNext(trail)?.lessonTitle, 'b1');
  });

  it('indica quando há tentativa aberta para retomar', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map());
    assert.equal(pickNext(trail, new Set([f.id(f.A, 0)]))?.resuming, true);
    assert.equal(pickNext(trail, new Set())?.resuming, false);
  });
});

describe('findLesson', () => {
  it('localiza a lição com seu tópico e disciplina, ou null', () => {
    const f = fixture();
    const trail = computeTrail(f.catalog, new Map());
    const hit = findLesson(trail, f.id(f.B, 1));
    assert.equal(hit?.topic.slug, 'b');
    assert.equal(hit?.subject.slug, 'x');
    assert.equal(hit?.lesson.status, 'locked');
    assert.equal(findLesson(trail, 99999), null);
  });
});
