/** Registro único de respostas (fase H): formatos, repetição, versão, correção tardia. As telas dos formatos novos ainda não existem; aqui se testa o registro. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { transaction } from '../src/server/db/connection';
import { applyAnswer } from '../src/server/modules/answers/apply';
import { FORMATS, decodeResponse, type AnswerFormat } from '../src/server/modules/answers/formats';
import { gradeAnswer } from '../src/server/modules/answers/registry';
import { getMastery } from '../src/server/modules/pedagogy/service';
import { startServer, type TestServer } from './helpers';

let s: TestServer; let uid: number; let att: number; let qs: number[]; const now = new Date('2026-12-26T12:00:00Z');
const one = (sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
beforeEach(async () => { s = await startServer(); uid = Number(s.db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('a@t.com', 'A', 'x')").run().lastInsertRowid); const l = one('SELECT id FROM lessons ORDER BY id LIMIT 1').id; att = Number(s.db.prepare("INSERT INTO attempts (user_id, kind, lesson_id, started_at) VALUES (?, 'lesson', ?, ?)").run(uid, l, now.toISOString()).lastInsertRowid); qs = (s.db.prepare('SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id ORDER BY l.topic_id <> (SELECT topic_id FROM lessons WHERE id = ?), q.id').all(l) as any[]).map((r) => r.id); });
afterEach(() => s.close());
const SAMPLE: Record<AnswerFormat, any> = { multiple_choice: { position: 2 }, multiple_select: { positions: [0, 2] }, short_text: { text: 'vinte' }, true_false: { value: false }, numeric: { raw: '3,50', value: 3.5 }, fill_blanks: { blanks: ['fotossíntese', ''] }, matching: { pairs: [[0, 2], [1, 0]] }, ordering: { order: [2, 0, 1] }, open_text: { text: 'Porque a água…\n“aspas” e ção' }, flashcard: { recall: 'dificil' } };
const put = (i: number, format: AnswerFormat, response: any, grade: any = { correct: true }, extra = {}) => transaction(s.db, () => applyAnswer(s.db, { attemptId: att, userId: uid, questionId: qs[i]!, format, response, grade, localDate: '2026-12-26', now, ...extra }));

describe('uma estrutura comum para todos os formatos', () => {
  it('cada formato volta igual ao que a pessoa respondeu, com as mesmas colunas comuns', () => {
    assert.deepEqual((s.db.prepare('SELECT slug FROM answer_formats ORDER BY slug').all() as any[]).map((r) => r.slug), [...FORMATS].sort(), 'banco e código conhecem os mesmos formatos');
    FORMATS.forEach((f, i) => { const { id } = put(i, f, SAMPLE[f], f === 'ordering' ? { correct: false, score: 0.5 } : { correct: true }); const r = one('SELECT * FROM answers WHERE id = ?', id); assert.deepEqual(decodeResponse(f, r.response), SAMPLE[f], f); assert.deepEqual([r.format, r.question_version, r.local_date, r.score], [f, 1, '2026-12-26', f === 'ordering' ? 0.5 : 1]); assert.equal(r.option_count, f === 'multiple_choice' ? 4 : f === 'true_false' ? 2 : null); });
    assert.equal(one('SELECT answers a FROM study_days WHERE user_id = ?', uid).a, FORMATS.length); assert.equal(one('SELECT COUNT(*) n FROM review_items WHERE user_id = ?', uid).n, FORMATS.length);
  });
  it('resposta malformada é recusada e não deixa rastro (nem agenda, nem dia de estudo)', () => {
    for (const [f, v] of [['multiple_choice', { position: -1 }], ['multiple_choice', { position: 1, certo: true }], ['ordering', { order: [1, 1] }], ['matching', { pairs: [[0, 1], [0, 2]] }], ['open_text', { text: '' }], ['numeric', { raw: '1', value: Infinity }]] as [AnswerFormat, any][]) assert.throws(() => put(0, f, v), /Resposta inválida/, f);
    for (const t of ['answers', 'review_items', 'study_days']) assert.equal(one(`SELECT COUNT(*) n FROM ${t}`).n, 0, t);
  });
  it('acerto sem alternativas não é descontado como chute; verdadeiro ou falso é descontado em metade', () => {
    const goal = one("SELECT id FROM goals WHERE slug = 'enem'").id; const point = (f: AnswerFormat) => { s.db.exec('DELETE FROM answers; DELETE FROM review_items'); for (let i = 0; i < 4; i++) put(i, f, SAMPLE[f], { correct: i < 3 }); s.db.exec("DROP TRIGGER IF EXISTS answers_are_final; UPDATE answers SET difficulty = 'medio'"); return getMastery(s.db, uid, goal, '2026-12-26').topics.find((t) => t.estimate)!.estimate!.correctedPoint; };
    assert.deepEqual([point('numeric'), point('multiple_choice'), point('true_false')], [0.75, 0.667, 0.5]); // (0,75−p)/(1−p) com p = 0, 1/4 e 1/2
  });
});

describe('proteção do histórico', () => {
  it('a mesma resposta enviada de novo não vira segundo registro, e nada mais muda', () => {
    put(0, 'multiple_choice', { position: 1 }); assert.throws(() => put(0, 'multiple_choice', { position: 2 }), /UNIQUE/); assert.deepEqual([one('SELECT COUNT(*) n FROM answers').n, one('SELECT answers a FROM study_days').a, JSON.parse(one('SELECT response r FROM answers').r).position], [1, 1, 1]);
  });
  it('corrigida, não se reescreve nem por SQL direto; o XP pode ser lançado depois', () => {
    const { id } = put(0, 'multiple_choice', { position: 1 }); for (const set of ["response = '{}'", 'is_correct = 0', 'question_version = 9', "answered_at = 'x'"]) assert.throws(() => s.db.exec(`UPDATE answers SET ${set} WHERE id = ${id}`), /answer_is_final/, set); s.db.exec(`UPDATE answers SET xp_earned = 5 WHERE id = ${id}`);
  });
  it('discursiva espera correção: não conta como evidência nem agenda revisão até alguém corrigir, uma vez só', () => {
    const { id, schedule } = put(0, 'open_text', SAMPLE.open_text, null); assert.equal(schedule, null); assert.deepEqual([one('SELECT COUNT(*) n FROM answer_events').n, one('SELECT COUNT(*) n FROM review_items').n, one('SELECT answers a FROM study_days').a], [0, 0, 1], 'estudou, mas ainda não há certo nem errado');
    gradeAnswer(s.db, id, { correct: false, score: 0.4 }, 'Faltou citar a energia luminosa.'); assert.deepEqual([one('SELECT is_correct c FROM answer_events').c, one('SELECT score x, feedback f FROM answers').x, one('SELECT feedback f FROM answers').f], [0, 0.4, 'Faltou citar a energia luminosa.']); assert.throws(() => gradeAnswer(s.db, id, { correct: true }), /já foi corrigida/);
  });
  it('guarda a versão da questão respondida; editar depois não muda o passado', () => {
    put(0, 'multiple_choice', { position: 1 }); s.db.prepare("UPDATE questions SET version = 2, difficulty = 'dificil' WHERE id = ?").run(qs[0]!); const a2 = Number(s.db.prepare("INSERT INTO attempts (user_id, kind, local_date, started_at) VALUES (?, 'review', '2026-12-27', 'x')").run(uid).lastInsertRowid); put(0, 'multiple_choice', { position: 1 }, { correct: true }, { attemptId: a2, localDate: '2026-12-27' });
    const r = s.db.prepare('SELECT question_version v, difficulty d FROM answers ORDER BY id').all() as any[]; assert.deepEqual(r.map((x) => x.v), [1, 2]); assert.notEqual(r[0].d, r[1].d);
  });
});

describe('módulos do servidor', () => {
  const root = path.join(import.meta.dirname, '../src/server'); const files = fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => path.join(root, f));
  /** Só importações de código: `import type` desaparece na compilação. */
  const deps = new Map(files.map((f) => [f, [...fs.readFileSync(f, 'utf8').matchAll(/^import (?!type\b)[^;]*?from '(\.[^']+)'/gm)].map((m) => path.resolve(path.dirname(f), `${m[1]}.ts`)).filter((x) => fs.existsSync(x))]));
  it('nenhuma dependência em círculo entre arquivos', () => {
    const state = new Map<string, number>(); const found: string[] = []; const visit = (f: string, trail: string[]): void => { if (state.get(f) === 2) return; if (state.get(f) === 1) { found.push([...trail.slice(trail.indexOf(f)), f].map((x) => path.relative(root, x)).join(' → ')); return; } state.set(f, 1); for (const d of deps.get(f) ?? []) visit(d, [...trail, f]); state.set(f, 2); }; for (const f of files) visit(f, []); assert.deepEqual(found, []);
  });
  it('só o registro grava em `answers`, e ninguém lê tabela histórica', () => {
    for (const f of files) { const rel = path.relative(root, f); if (rel.startsWith('db/')) continue; const src = fs.readFileSync(f, 'utf8'); if (rel !== 'modules/answers/registry.ts') assert.doesNotMatch(src, /(INSERT (OR \w+ )?INTO|UPDATE|DELETE FROM) answers\b/, rel); assert.doesNotMatch(src, /\blegacy_|lesson_attempts|attempt_answers|review_answers|exam_attempts|exam_answers/, rel); }
  });
  it('o motor pedagógico só lê: não grava nada', () => { for (const f of files.filter((x) => x.includes('/pedagogy/'))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /\b(INSERT|UPDATE|DELETE)\b/, f); });
});
