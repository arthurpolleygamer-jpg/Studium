/** Auditoria de flashcards (Issue #32): fixa o que existe hoje. Só o registro de respostas conhece o formato; não há autoria, pacote nem tela. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { transaction } from '../src/server/db/connection';
import { applyAnswer } from '../src/server/modules/answers/apply';
import { FORMATS, RESPONSE, decodeResponse, encodeResponse } from '../src/server/modules/answers/formats';
import { validateQuestionData } from '../src/server/modules/cms/validate';
import { startServer, type TestServer } from './helpers';

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const SRC = path.resolve(process.cwd(), 'src');

describe('flashcards: o que está apenas modelado', () => {
  it('o registro aceita só a autoavaliação com quatro níveis e recusa o resto', () => {
    assert.ok(FORMATS.includes('flashcard'));
    for (const recall of ['errei', 'dificil', 'bom', 'facil'] as const) assert.deepEqual(decodeResponse('flashcard', encodeResponse('flashcard', { recall })), { recall });
    for (const v of [{ recall: 'otimo' }, {}, { recall: 'bom', extra: 1 }, { recall: 3 }]) assert.equal(RESPONSE.flashcard.safeParse(v).success, false, JSON.stringify(v));
  });
  it('não há como criar uma questão de flashcard: a autoria recusa o formato', () => {
    const r = validateQuestionData({ lessonId: 1, prompt: 'Frente do cartão', explanation: 'Verso', difficulty: 'facil', source: 'autoral', options: [], correct: -1, origin: 'authorial', interaction: { format: 'flashcard' } });
    assert.equal(r.ok, false);
  });
  it('nenhuma tela nem rota do aluno menciona flashcard (sem fluxo de estudo)', () => {
    const hits = walk(SRC).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(path.join('answers', 'formats.ts')) && /flashcard/i.test(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(hits.map((f) => path.relative(SRC, f)), [path.join('server', 'db', 'migrations-structure.ts')]);
  });
});

describe('flashcards: resposta gravada no registro', () => {
  let s: TestServer; let uid: number; let att: number; let q: number; const now = new Date('2026-12-26T12:00:00Z');
  const n = (sql: string) => Number((s.db.prepare(sql).get() as { n: number }).n);
  beforeEach(async () => {
    s = await startServer(); uid = Number(s.db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('a@t.com', 'A', 'x')").run().lastInsertRowid);
    const l = (s.db.prepare('SELECT id FROM lessons ORDER BY id LIMIT 1').get() as { id: number }).id; att = Number(s.db.prepare("INSERT INTO attempts (user_id, kind, lesson_id, started_at) VALUES (?, 'lesson', ?, ?)").run(uid, l, now.toISOString()).lastInsertRowid);
    q = (s.db.prepare('SELECT id FROM questions WHERE lesson_id = ? ORDER BY id LIMIT 1').get(l) as { id: number }).id;
  });
  afterEach(() => s.close());
  it('sem correção, o cartão não agenda revisão, não vira evidência nem dá XP; só conta como dia estudado', () => {
    const { id, schedule } = transaction(s.db, () => applyAnswer(s.db, { attemptId: att, userId: uid, questionId: q, format: 'flashcard', response: { recall: 'facil' }, grade: null, localDate: '2026-12-26', now }));
    assert.equal(schedule, null);
    const a = s.db.prepare('SELECT format, is_correct, xp_earned FROM answers WHERE id = ?').get(id) as any; assert.deepEqual({ ...a }, { format: 'flashcard', is_correct: null, xp_earned: 0 });
    assert.deepEqual([n('SELECT COUNT(*) n FROM review_items'), n('SELECT COUNT(*) n FROM answer_events')], [0, 0]);
    assert.equal(n('SELECT answers n FROM study_days'), 1);
  });
});
