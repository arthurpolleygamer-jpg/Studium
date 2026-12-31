/** Pré-requisitos e próxima atividade: regressão do comportamento atual, sem política nova (Issue #24). Ver docs/recomendacoes.md. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { SubjectSummary } from '../src/shared/api';
import { validatePlan, type PlanSection } from '../src/server/modules/curriculum/paths';
import { computeTrail, pickNext } from '../src/server/modules/learning/trail';
import { startServer, type TestServer } from './helpers';

let nextId = 1;
type Ref = { id: number; slug: string; name: string };
const lesson = (title: string, required = true) => ({ id: nextId++, slug: title, title, summary: '', position: 1, questionCount: 4, xpReward: 20, required });
const topic = (slug: string, lessons: ReturnType<typeof lesson>[], prerequisites: Ref[] = []) => ({ id: nextId++, unit: null, slug, name: slug.toUpperCase(), description: '', position: 1, prerequisites, lessons });
const ref = (t: { id: number; slug: string; name: string }): Ref => ({ id: t.id, slug: t.slug, name: t.name });
const subject = (id: number, slug: string, topics: SubjectSummary['topics']): SubjectSummary => ({ id, slug, name: slug.toUpperCase(), position: id, area: null, topics });
const done = { bestPercent: 100, completed: true };
const status = (trail: ReturnType<typeof computeTrail>) => Object.fromEntries(trail.flatMap((s) => s.topics.map((t) => [t.slug, t.status])));

describe('pré-requisitos na trilha do aluno', () => {
  beforeEach(() => { nextId = 1; });

  it('pré-requisito em OUTRA matéria libera o tópico (vale entre matérias)', () => {
    const a = topic('a', [lesson('a1')]); const b = topic('b', [lesson('b1')], [ref(a)]);
    const catalog = [subject(100, 'x', [a]), subject(101, 'y', [b])];
    assert.deepEqual(status(computeTrail(catalog, new Map())), { a: 'available', b: 'locked' });
    assert.deepEqual(status(computeTrail(catalog, new Map([[a.lessons[0]!.id, done]]))), { a: 'mastered', b: 'available' });
  });

  it('vários pré-requisitos: só libera quando todos estão concluídos', () => {
    const a = topic('a', [lesson('a1')]); const b = topic('b', [lesson('b1')]); const c = topic('c', [lesson('c1')], [ref(a), ref(b)]);
    const catalog = [subject(100, 'x', [a, b, c])];
    assert.equal(status(computeTrail(catalog, new Map([[a.lessons[0]!.id, done]]))).c, 'locked');
    assert.equal(status(computeTrail(catalog, new Map([[a.lessons[0]!.id, done], [b.lessons[0]!.id, done]]))).c, 'available');
  });

  it('círculo no catálogo (A↔B): os dois ficam trancados e nada é sugerido (comportamento atual, defendido só pela validação do plano)', () => {
    const a = topic('a', [lesson('a1')]); const b = topic('b', [lesson('b1')], [ref(a)]); a.prerequisites = [ref(b)];
    const trail = computeTrail([subject(100, 'x', [a, b])], new Map());
    assert.deepEqual(status(trail), { a: 'locked', b: 'locked' });
    assert.equal(pickNext(trail), null);
  });

  it('pré-requisito que não existe no catálogo tranca o tópico para sempre (sem sugestão)', () => {
    const a = topic('a', [lesson('a1')], [{ id: 99999, slug: 'sumiu', name: 'Sumiu' }]);
    const trail = computeTrail([subject(100, 'x', [a])], new Map());
    assert.equal(status(trail).a, 'locked'); assert.equal(pickNext(trail), null);
  });

  it('o que o aluno já começou não volta a ser trancado, mesmo com pré-requisito novo', () => {
    const a = topic('a', [lesson('a1'), lesson('a2')]); const novo = topic('novo', [lesson('n1')]); a.prerequisites = [ref(novo)];
    const trail = computeTrail([subject(100, 'x', [novo, a])], new Map([[a.lessons[0]!.id, done]]));
    assert.equal(status(trail).a, 'in_progress'); assert.equal(pickNext(trail)?.lessonTitle, 'a2');
  });
});

describe('próxima atividade sugerida (pickNext)', () => {
  beforeEach(() => { nextId = 1; });

  it('nunca sugere lição opcional; tópico só com opcional ainda disponível não entra', () => {
    const a = topic('a', [lesson('a1', false), lesson('a2')]);
    const trail = computeTrail([subject(100, 'x', [a])], new Map());
    assert.equal(pickNext(trail)?.lessonTitle, 'a2');
    const b = topic('b', [lesson('b1', false)]);
    // sem nenhuma obrigatória no tópico, o catálogo as promove; aqui o dado cru só tem opcional
    assert.equal(pickNext(computeTrail([subject(100, 'x', [b])], new Map())), null);
  });

  it('ordem fixa: tópico iniciado primeiro; senão o primeiro liberado na ordem das matérias', () => {
    const a = topic('a', [lesson('a1')]); const b = topic('b', [lesson('b1'), lesson('b2')]);
    const catalog = [subject(100, 'x', [a]), subject(101, 'y', [b])];
    assert.equal(pickNext(computeTrail(catalog, new Map()))?.lessonTitle, 'a1');
    assert.equal(pickNext(computeTrail(catalog, new Map([[b.lessons[0]!.id, done]])))?.lessonTitle, 'b2');
  });

  it('o resultado explica só ONDE (lição, tópico, matéria, progresso, retomada), nunca POR QUÊ', () => {
    const a = topic('a', [lesson('a1')]);
    const next = pickNext(computeTrail([subject(100, 'x', [a])], new Map()))!;
    assert.deepEqual(Object.keys(next).sort(), ['lessonId', 'lessonTitle', 'resuming', 'subjectName', 'topicCompleted', 'topicName', 'topicTotal']);
  });

  it('não recebe revisão pendente nem domínio: a assinatura só aceita a trilha e as tentativas abertas', () => {
    assert.equal(pickNext.length, 1 + 0 /* o segundo parâmetro tem valor padrão */);
  });
});

describe('validação do plano da trilha (defesa contra círculo e referência quebrada)', () => {
  let s: TestServer;
  beforeEach(async () => { s = await startServer(); });
  afterEach(() => s.close());

  it('recusa círculo, auto-referência e pré-requisito fora da trilha', () => {
    const subj = s.db.prepare("SELECT n.id FROM curriculum_nodes n JOIN node_types k ON k.slug = n.node_type WHERE k.role = 'subject' ORDER BY n.id LIMIT 1").get() as { id: number };
    const tops = s.db.prepare('SELECT id FROM topics ORDER BY id LIMIT 2').all() as { id: number }[]; const [x, y] = [tops[0]!.id, tops[1]!.id];
    const plan = (rx: number[], ry: number[]): PlanSection[] => [{ nodeId: subj.id, stages: [{ nodeId: x, requires: rx, items: [] }, { nodeId: y, requires: ry, items: [] }] }];
    assert.deepEqual(validatePlan(s.db, plan([], [x])), [], 'sem círculo: aceito');
    assert.ok(validatePlan(s.db, plan([y], [x])).includes('Os pré-requisitos formam um círculo.'));
    assert.ok(validatePlan(s.db, plan([x], [])).some((m) => m.includes('não é outra estrela')), 'auto-referência');
    assert.ok(validatePlan(s.db, plan([999999], [])).some((m) => m.includes('não é outra estrela')), 'referência quebrada');
  });

  it('o banco também recusa círculo entre etapas (gatilho path_requirement_no_cycle)', () => {
    const st = s.db.prepare('SELECT id FROM path_stages ORDER BY id LIMIT 2').all() as { id: number }[]; const [x, y] = [st[0]!.id, st[1]!.id];
    s.db.prepare('DELETE FROM path_stage_requirements WHERE stage_id IN (?, ?)').run(x, y);
    s.db.prepare('INSERT INTO path_stage_requirements (stage_id, requires_stage_id) VALUES (?, ?)').run(x, y);
    assert.throws(() => s.db.prepare('INSERT INTO path_stage_requirements (stage_id, requires_stage_id) VALUES (?, ?)').run(y, x), /path_cycle/);
  });
});
