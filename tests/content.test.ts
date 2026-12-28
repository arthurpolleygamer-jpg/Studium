import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDb, type Db } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { goals } from '../src/server/modules/content/enem';
import { seedContent } from '../src/server/modules/content/seed';
import type { GoalSeed } from '../src/server/modules/content/types';
import { validateContent } from '../src/server/modules/content/validate';
import { addDays, daysBetween, isValidIsoDate, isValidTimezone, localDate } from '../src/server/lib/time';

const clone = <T>(x: T): T => structuredClone(x);
const count = (db: Db, table: string) => (db.prepare(`SELECT COUNT(*) c FROM ${table}`).get() as { c: number }).c;

function freshDb(): Db {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

describe('conteúdo ENEM (real)', () => {
  it('passa na validação de integridade', () => {
    assert.deepEqual(validateContent(goals), []);
  });

  it('tem o tamanho esperado do MVP', () => {
    const enem = goals.find((g) => g.slug === 'enem')!;
    assert.deepEqual(enem.subjects.map((s) => s.slug), ['matematica', 'portugues']);
    const questions = enem.subjects.flatMap((s) => s.topics.flatMap((t) => t.lessons.flatMap((l) => l.questions)));
    assert.equal(questions.length, 40);
    assert.ok(questions.every((q) => q.options.length === 4));
    assert.ok(questions.every((q) => q.source.includes('rascunho')), 'toda questão autoral deve estar marcada como rascunho');
  });

  it('distribui o gabarito entre as posições (sem padrão previsível)', () => {
    const enem = goals.find((g) => g.slug === 'enem')!;
    const qs = enem.subjects.flatMap((s) => s.topics.flatMap((t) => t.lessons.flatMap((l) => l.questions)));
    const byPos = [0, 1, 2, 3].map((i) => qs.filter((q) => q.correct === i).length);
    for (const n of byPos) assert.ok(n >= 6 && n <= 14, `distribuição desbalanceada: ${byPos.join(',')}`);
  });

  it('explicações não citam a posição das alternativas (a ordem pode mudar)', () => {
    const enem = goals.find((g) => g.slug === 'enem')!;
    const qs = enem.subjects.flatMap((s) => s.topics.flatMap((t) => t.lessons.flatMap((l) => l.questions)));
    const positional = /\b(primeira|segunda|terceira|quarta|última|ultima)\s+(alternativa|opção|opcao)|\b(alternativa|opção)\s+[A-E]\b/i;
    const offenders = qs.filter((q) => positional.test(q.explanation)).map((q) => q.key);
    assert.deepEqual(offenders, []);
  });

  it('objetivos ainda indisponíveis são declarados como tal', () => {
    assert.equal(goals.find((g) => g.slug === 'vestibulares')!.available, false);
    assert.equal(goals.find((g) => g.slug === 'concursos')!.available, false);
  });
});

/** Extrai o primeiro número de um rótulo em formato brasileiro ("R$ 2.160,00", "22,5%", "−3"). */
function brNumber(label: string): number {
  const m = label.replace('−', '-').replace('R$', '').match(/-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+(?:,\d+)?/);
  assert.ok(m, `sem número em "${label}"`);
  return Number(m[0].replace(/\./g, '').replace(',', '.'));
}

describe('gabarito de matemática: conferência por cálculo independente', () => {
  const enem = goals.find((g) => g.slug === 'enem')!;
  const all = new Map(
    enem.subjects.flatMap((s) => s.topics.flatMap((t) => t.lessons.flatMap((l) => l.questions))).map((q) => [q.key, q]),
  );
  const correctLabel = (key: string) => {
    const q = all.get(key);
    assert.ok(q, `questão ${key} não existe`);
    return q.options[q.correct]!;
  };

  // [chave, valor calculado direto do enunciado]
  const numeric: [string, number][] = [
    ['mat.razao.escala.q3', 270 / 18],
    ['mat.razao.escala.q4', (60 / 3) * 7],
    ['mat.razao.regra3.q1', (40 / 5) * 8],
    ['mat.razao.regra3.q2', (4 * 6) / 8],
    ['mat.razao.regra3.q3', (300 * 8) / 120],
    ['mat.razao.regra3.q4', 360 / 120],
    ['mat.porcentagem.calculo.q1', 0.15 * 240],
    ['mat.porcentagem.calculo.q2', (14 / 40) * 100],
    ['mat.porcentagem.calculo.q3', 90 / 0.2],
    ['mat.porcentagem.calculo.q4', 0.62 * 500],
    ['mat.porcentagem.variacao.q1', 200 * 0.85],
    ['mat.porcentagem.variacao.q3', 2000 * 1.08],
    ['mat.porcentagem.variacao.q4', ((100 - 80) / 80) * 100],
    ['mat.funcao1.coef.q2', 6 / 2],
    ['mat.funcao1.coef.q4', -10 + 7],
    ['mat.funcao1.problemas.q1', 5 + 2 * 12],
    ['mat.funcao1.problemas.q2', (90 - 60) / 1.5],
    ['mat.funcao1.problemas.q3', 30 / 2],
    ['mat.funcao1.problemas.q4', 20 / (10 - 5)],
  ];
  for (const [key, expected] of numeric) {
    it(`${key} = ${expected}`, () => {
      assert.ok(Math.abs(brNumber(correctLabel(key)) - expected) < 1e-9, `gabarito "${correctLabel(key)}" ≠ ${expected}`);
    });
  }

  it('mat.razao.escala.q1: razão 12/30 = 2/5', () => {
    const g = (a: number, b: number): number => (b === 0 ? a : g(b, a % b));
    const d = g(12, 30);
    assert.equal(correctLabel('mat.razao.escala.q1'), `${12 / d}/${30 / d}`);
  });

  it('mat.razao.escala.q2: 4 cm × 50.000 = 2 km', () => {
    const km = (4 * 50_000) / 100_000;
    assert.equal(brNumber(correctLabel('mat.razao.escala.q2')), km);
    assert.match(correctLabel('mat.razao.escala.q2'), /km/);
  });

  it('mat.porcentagem.variacao.q2: +10% depois −10% resulta em −1%', () => {
    const change = Math.round((1.1 * 0.9 - 1) * 100);
    assert.equal(change, -1);
    assert.match(correctLabel('mat.porcentagem.variacao.q2'), /diminuiu 1%/);
  });

  it('mat.funcao1.coef.q3: reta por (0,4) e (2,10) é 3x + 4', () => {
    const a = (10 - 4) / (2 - 0);
    const b = 4;
    assert.equal(correctLabel('mat.funcao1.coef.q3'), `f(x) = ${a}x + ${b}`);
  });

  it('mat.funcao1.problemas.q4: a igualdade 20 + 5x = 10x vale em x = 4', () => {
    assert.equal(20 + 5 * 4, 10 * 4);
    assert.equal(brNumber(correctLabel('mat.funcao1.problemas.q4')), 4);
  });

  it('mat.funcao1.coef.q1: f(x)=3x−5 tem coeficiente angular 3 e é crescente', () => {
    assert.match(correctLabel('mat.funcao1.coef.q1'), /^3; a reta é crescente$/);
  });
});

describe('validador de conteúdo', () => {
  const base = (): GoalSeed[] => clone(goals);
  const firstLesson = (g: GoalSeed[]) => g[0]!.subjects[0]!.topics[0]!.lessons[0]!;

  it('detecta alternativa correta fora do intervalo', () => {
    const g = base();
    firstLesson(g).questions[0]!.correct = 9;
    assert.ok(validateContent(g).some((e) => /fora do intervalo/.test(e)));
  });

  it('detecta key duplicada, alternativas repetidas, enunciado e fonte vazios', () => {
    const g = base();
    const qs = firstLesson(g).questions;
    qs[1]!.key = qs[0]!.key;
    qs[2]!.options = ['a', 'A', 'b', 'c'];
    qs[3]!.prompt = ' ';
    qs[3]!.source = '';
    const errs = validateContent(g).join('\n');
    assert.match(errs, /key duplicada/);
    assert.match(errs, /alternativas repetidas/);
    assert.match(errs, /enunciado vazio/);
    assert.match(errs, /sem fonte/);
  });

  it('detecta pré-requisito inexistente ou apontando para tópico posterior', () => {
    const g = base();
    const topics = g[0]!.subjects[0]!.topics;
    topics[0]!.prerequisite = 'funcoes-1-grau'; // existe, mas vem depois
    topics[1]!.prerequisite = 'fantasma';
    const errs = validateContent(g).filter((e) => /pré-requisito/.test(e));
    assert.equal(errs.length, 2);
  });

  it('detecta lição com menos de 3 questões e tópico sem lições', () => {
    const g = base();
    firstLesson(g).questions.length = 2;
    g[0]!.subjects[0]!.topics[1]!.lessons = [];
    const errs = validateContent(g).join('\n');
    assert.match(errs, /ao menos 3 questões/);
    assert.match(errs, /sem lições/);
  });

  it('detecta objetivo indisponível com disciplinas e disponível sem disciplinas', () => {
    const g = base();
    g[0]!.available = false;
    g[1]!.available = true;
    const errs = validateContent(g).join('\n');
    assert.match(errs, /indisponível não deveria ter disciplinas/);
    assert.match(errs, /disponível sem disciplinas/);
  });

  it('detecta slug inválido', () => {
    const g = base();
    g[0]!.subjects[0]!.slug = 'Matemática!';
    assert.ok(validateContent(g).some((e) => /slug inválido/.test(e)));
  });
});

describe('seed', () => {
  it('grava a hierarquia completa e as chaves de pré-requisito', () => {
    const db = freshDb();
    const r = seedContent(db, goals);
    assert.deepEqual(
      { g: r.goals, s: r.subjects, t: r.topics, l: r.lessons, q: r.questions },
      { g: 3, s: 2, t: 5, l: 10, q: 40 },
    );
    assert.equal(count(db, 'question_options'), 160);
    const pre = db
      .prepare(
        `SELECT t.slug, p.slug AS pre FROM path_stages a JOIN topics t ON t.id = a.node_id LEFT JOIN path_stage_requirements r ON r.stage_id = a.id LEFT JOIN path_stages b ON b.id = r.requires_stage_id LEFT JOIN topics p ON p.id = b.node_id ORDER BY a.id`,
      )
      .all() as { slug: string; pre: string | null }[];
    assert.deepEqual(
      pre.map((x) => `${x.slug}<-${x.pre}`),
      [
        'razao-proporcao<-null',
        'porcentagem<-razao-proporcao',
        'funcoes-1-grau<-porcentagem',
        'interpretacao-texto<-null',
        'funcoes-linguagem<-interpretacao-texto',
      ],
    );
    db.close();
  });

  it('o banco garante exatamente uma alternativa correta por questão', () => {
    const db = freshDb();
    seedContent(db, goals);
    const bad = db
      .prepare(
        `SELECT q.id FROM questions q
          WHERE (SELECT COUNT(*) FROM question_options o WHERE o.question_id = q.id AND o.is_correct = 1) <> 1`,
      )
      .all();
    assert.deepEqual(bad, []);
    // E recusa uma segunda correta (índice parcial único).
    assert.throws(() => db.prepare('UPDATE question_options SET is_correct = 1 WHERE question_id = 1 AND position = 0').run());
    db.close();
  });

  it('é idempotente: rodar de novo não duplica nem troca IDs', () => {
    const db = freshDb();
    seedContent(db, goals);
    const before = db.prepare('SELECT id, key FROM questions ORDER BY id').all();
    const lessonsBefore = db.prepare('SELECT id, slug FROM lessons ORDER BY id').all();
    const again = seedContent(db, goals);
    assert.deepEqual(db.prepare('SELECT id, key FROM questions ORDER BY id').all(), before);
    assert.deepEqual(db.prepare('SELECT id, slug FROM lessons ORDER BY id').all(), lessonsBefore);
    assert.equal(count(db, 'questions'), 40);
    assert.equal(count(db, 'question_options'), 160);
    assert.deepEqual(again.orphanedQuestionKeys, []);
    db.close();
  });

  it('propaga correções de texto e de gabarito mantendo o ID da questão', () => {
    const db = freshDb();
    seedContent(db, goals);
    const key = 'mat.razao.escala.q3';
    const idBefore = (db.prepare('SELECT id FROM questions WHERE key = ?').get(key) as { id: number }).id;

    const edited = clone(goals);
    const q = edited[0]!.subjects[0]!.topics[0]!.lessons[0]!.questions[2]!;
    assert.equal(q.key, key);
    q.prompt = 'ENUNCIADO CORRIGIDO';
    q.correct = 0; // muda o gabarito de 3 para 0
    seedContent(db, edited);

    const row = db.prepare('SELECT id, prompt FROM questions WHERE key = ?').get(key) as { id: number; prompt: string };
    assert.equal(row.id, idBefore);
    assert.equal(row.prompt, 'ENUNCIADO CORRIGIDO');
    const correct = db
      .prepare('SELECT position FROM question_options WHERE question_id = ? AND is_correct = 1')
      .all(idBefore) as { position: number }[];
    assert.deepEqual(correct.map((c) => c.position), [0]);
    db.close();
  });

  it('reordena questões e reduz alternativas sem violar restrições', () => {
    const db = freshDb();
    seedContent(db, goals);
    const edited = clone(goals);
    const lesson = edited[0]!.subjects[0]!.topics[0]!.lessons[0]!;
    lesson.questions.reverse(); // troca todas as posições
    lesson.questions[0]!.options = lesson.questions[0]!.options.slice(0, 3);
    lesson.questions[0]!.correct = 0;
    seedContent(db, edited);

    const first = db
      .prepare('SELECT key FROM questions q WHERE lesson_id = (SELECT id FROM lessons WHERE slug = ?) ORDER BY position')
      .all('razao-escala') as { key: string }[];
    assert.deepEqual(first.map((r) => r.key), lesson.questions.map((q) => q.key));
    assert.equal(
      (db.prepare('SELECT COUNT(*) c FROM question_options WHERE question_id = (SELECT id FROM questions WHERE key = ?)').get(lesson.questions[0]!.key) as { c: number }).c,
      3,
    );
    db.close();
  });

  it('não apaga questões removidas do conteúdo: só as reporta', () => {
    const db = freshDb();
    seedContent(db, goals);
    const edited = clone(goals);
    edited[0]!.subjects[0]!.topics[0]!.lessons[0]!.questions.pop();
    const r = seedContent(db, edited);
    assert.deepEqual(r.orphanedQuestionKeys, ['mat.razao.escala.q4']);
    assert.equal(count(db, 'questions'), 40);
    db.close();
  });

  it('recusa conteúdo inválido sem gravar nada', () => {
    const db = freshDb();
    const bad = clone(goals);
    bad[0]!.subjects[0]!.topics[0]!.lessons[0]!.questions[0]!.correct = 99;
    assert.throws(() => seedContent(db, bad), /Conteúdo inválido/);
    assert.equal(count(db, 'goals'), 0);
    assert.equal(count(db, 'questions'), 0);
    db.close();
  });
});

describe('utilitários de tempo', () => {
  it('localDate respeita o fuso (virada de dia em Boa Vista, UTC−4)', () => {
    const instant = new Date('2026-11-23T02:00:00Z');
    assert.equal(localDate(instant, 'America/Boa_Vista'), '2026-11-22');
    assert.equal(localDate(instant, 'UTC'), '2026-11-23');
    assert.equal(localDate(instant, 'Asia/Tokyo'), '2026-11-23');
  });

  it('valida datas de calendário reais', () => {
    assert.equal(isValidIsoDate('2026-02-28'), true);
    assert.equal(isValidIsoDate('2028-02-29'), true);
    assert.equal(isValidIsoDate('2026-02-29'), false);
    assert.equal(isValidIsoDate('2026-02-30'), false);
    assert.equal(isValidIsoDate('2026-13-01'), false);
    assert.equal(isValidIsoDate('26-1-1'), false);
    assert.equal(isValidIsoDate('2026-11-23T00:00'), false);
  });

  it('calcula diferença e soma de dias atravessando mês e ano', () => {
    assert.equal(daysBetween('2026-11-23', '2026-11-23'), 0);
    assert.equal(daysBetween('2026-11-23', '2027-01-01'), 39);
    assert.equal(daysBetween('2026-11-23', '2026-11-20'), -3);
    assert.equal(addDays('2026-12-30', 3), '2027-01-02');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  });

  it('valida fusos IANA', () => {
    assert.equal(isValidTimezone('America/Sao_Paulo'), true);
    assert.equal(isValidTimezone('Marte/Olympus'), false);
  });
});
