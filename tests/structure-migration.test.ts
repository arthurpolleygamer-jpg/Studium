/** Prova de que as migrações 0022 e 0023 não mudam nada para o aluno: compara com o que o código ANTERIOR mostrava (fixtures/scenario.ts). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import { createApp } from '../src/server/app';
import { loadConfig } from '../src/server/config';
import { openDb, type Db } from '../src/server/db/connection';
import { migrate, pendingOnExisting } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { backupBeforeMigration } from '../src/server/modules/cms/backup';
import { enemCurriculum } from '../src/server/modules/content/curriculum';
import { goals } from '../src/server/modules/content/enem';
import { organizeContent } from '../src/server/modules/content/organize';
import { seedContent } from '../src/server/modules/content/seed';
import { checkTree } from '../src/server/modules/curriculum/nodes';
import { part2, snapshot, type World } from './fixtures/scenario';
import { Client, tempDir } from './helpers';

const fx = (f: string) => zlib.gunzipSync(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', f)));
const expected = JSON.parse(fx('expected-0021.json.gz').toString()) as { before: any; after: any };
/** O que mudou de FORMA de propósito: pré-requisito virou lista; lição ganhou "obrigatória"; na exportação nada muda nestas chaves. */
function oldShape(v: any): any {
  if (Array.isArray(v)) return v.map(oldShape); if (!v || typeof v !== 'object') return v;
  const o: any = {}; for (const k of Object.keys(v)) { if (k === 'required') { assert.equal(v[k], true); continue; } if (k === 'prerequisites') { assert.ok(v[k].length <= 1); o.prerequisiteSlug = v[k][0]?.slug ?? null; continue; } o[k] = oldShape(v[k]); } return o;
}
const old = (): { db: Db; dir: string; file: string } => { const dir = tempDir(); const file = path.join(dir, 'a.db'); fs.writeFileSync(file, fx('db-0021.sqlite.gz')); return { db: openDb(file), dir, file }; };
const n = (db: Db, sql: string, ...a: any[]) => (db.prepare(sql).get(...a) as { n: number }).n;

describe('migração da estrutura: o aluno não percebe', () => {
  let db: Db; let close: () => void; let w: World; let now = new Date('2026-12-19T14:00:00Z');
  before(async () => {
    db = old().db; assert.deepEqual(migrate(db).applied, ['0022_curriculum_tree', '0023_answer_registry', '0024_content_links', '0025_content_engine', '0026_engine_history', '0027_content_packages', '0028_interactive_lessons']); seedContent(db, goals); organizeContent(db, enemCurriculum); // como numa partida do servidor
    const srv = createApp({ config: loadConfig({}), db, clock: () => now }); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${(srv.address() as any).port}`;
    w = { db, client: () => new Client(url) as any, setNow: (d) => { now = d; } }; close = () => { srv.closeAllConnections(); srv.close(); db.close(); };
  });
  after(() => close());

  it('cada XP de revisão continua ligado à resposta certa que o gerou', () => {
    const xp = n(db, "SELECT COUNT(*) n FROM xp_events WHERE kind = 'review_correct'"); assert.ok(xp > 100); assert.equal(n(db, "SELECT COUNT(*) n FROM xp_events x JOIN answers a ON a.id = x.ref_id AND a.user_id = x.user_id AND a.is_correct = 1 AND a.xp_earned = x.amount JOIN answer_reviews r ON r.answer_id = a.id WHERE x.kind = 'review_correct'"), xp);
  });
  it('logo depois: trilha, domínio, revisão, sequência, XP, simulados e resultados idênticos para os 5 alunos', async () => {
    const got = oldShape(await snapshot(w)); for (const who of Object.keys(expected.before)) for (const k of Object.keys(expected.before[who])) assert.deepEqual(got[who][k], expected.before[who][k], `${who} ${k}`);
  });
  it('e mais 4 dias de estudo dão exatamente o mesmo resultado que dariam antes (inclusive o XP de cada revisão)', async () => {
    await part2(w); const got = oldShape(await snapshot(w)); for (const who of Object.keys(expected.after)) for (const k of Object.keys(expected.after[who])) assert.deepEqual(got[who][k], expected.after[who][k], `${who} ${k}`);
  });
  it('respostas novas guardam a versão da questão; as antigas de questão editada ficam sem versão, em vez de uma inventada', () => {
    const edited = n(db, 'SELECT id n FROM questions WHERE version > 1'); for (const kind of ['lesson', 'review']) { const all = n(db, "SELECT COUNT(*) n FROM answer_events WHERE question_id = ? AND source = ? AND answered_at < '2026-12-19T23'", edited, kind); assert.ok(all > 0, kind); assert.equal(n(db, "SELECT COUNT(*) n FROM answer_events WHERE question_id = ? AND source = ? AND answered_at < '2026-12-19T23' AND question_version IS NULL", edited, kind), all, kind); }
    assert.equal(n(db, "SELECT COUNT(*) n FROM answers WHERE question_version IS NULL AND answered_at > '2026-12-19T23'"), 0); assert.ok(n(db, "SELECT COUNT(*) n FROM answers WHERE question_version = 2 AND answered_at > '2026-12-19T23'") > 0);
    assert.equal(n(db, 'SELECT COUNT(*) n FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.question_version IS NULL AND q.version = 1'), 0);
  });
  it('árvore coerente, chaves íntegras, professor e materiais na disciplina certa', () => {
    assert.equal(n(db, 'SELECT COUNT(*) n FROM questions WHERE version > 1'), 1, 'a partida do servidor não cria versões à toa'); assert.deepEqual(checkTree(db), []); assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual((db.prepare("SELECT s.slug FROM teacher_subjects t JOIN subjects s ON s.id = t.subject_id JOIN users u ON u.id = t.user_id WHERE u.email = 'teacher@t.com' ORDER BY s.slug").all() as any[]).map((r) => r.slug), ['fisica', 'matematica']);
    assert.equal((db.prepare('SELECT s.slug x FROM source_documents d JOIN subjects s ON s.id = d.subject_id').get() as any).x, 'historia');
    assert.deepEqual({ ...(db.prepare('SELECT status, length(data) = size ok, version FROM source_documents').get() as any) }, { status: 'queued', ok: 1, version: 0 }, 'documento antigo fica inteiro e entra na fila para ser relido');
  });
  it('tabelas antigas ficam congeladas, mas a exclusão de conta também limpa nelas', () => {
    for (const t of ['legacy_answer_events', 'legacy_attempt_answers', 'legacy_topics']) assert.throws(() => db.prepare(`UPDATE ${t} SET id = id`).run(), /histórica/);
    const uid = n(db, "SELECT id n FROM users WHERE email = 'ana@t.com'"); const others = n(db, 'SELECT COUNT(*) n FROM legacy_answer_events WHERE user_id <> ?', uid); assert.ok(n(db, 'SELECT COUNT(*) n FROM legacy_answer_events WHERE user_id = ?', uid) > 0);
    db.prepare('DELETE FROM users WHERE id = ?').run(uid); for (const t of ['legacy_answer_events', 'legacy_review_answers', 'legacy_lesson_attempts', 'legacy_exam_attempts', 'answers', 'attempts']) assert.equal(n(db, `SELECT COUNT(*) n FROM ${t} WHERE user_id = ?`, uid), 0, t); assert.equal(n(db, 'SELECT COUNT(*) n FROM legacy_answer_events'), others);
    assert.equal(n(db, 'SELECT COUNT(*) n FROM legacy_attempt_answers WHERE attempt_id NOT IN (SELECT id FROM legacy_lesson_attempts)'), 0); assert.equal(n(db, 'SELECT COUNT(*) n FROM answer_reviews WHERE answer_id NOT IN (SELECT id FROM answers)'), 0);
  });
});

describe('migração da estrutura: se algo der errado', () => {
  const dump = (db: Db) => JSON.stringify((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as any[]).map((t) => [t.name, db.prepare(`SELECT * FROM "${t.name}"`).all()]));
  it('dado que não fecha: a migração inteira é desfeita e o banco continua como estava', () => {
    const { db } = old(); migrate(db, migrations.filter((m) => m.id < '0023')); db.exec("DELETE FROM answer_events WHERE id = (SELECT MIN(id) FROM answer_events WHERE source = 'review')"); const before = dump(db);
    assert.throws(() => migrate(db), /desfeita.*\n- respostas em revisões: havia \d+, ficou \d+/); assert.equal(dump(db), before); assert.equal((db.prepare('PRAGMA foreign_keys').get() as any).foreign_keys, 1); db.close();
  });
  it('referência quebrada é percebida mesmo com as chaves desligadas durante a troca; e elas voltam a ligar', () => {
    const { db } = old(); db.exec("PRAGMA foreign_keys = OFF; INSERT INTO lesson_blocks (lesson_id, position, kind, body) VALUES (99999, 0, 'text', 'x'); PRAGMA foreign_keys = ON;"); const before = dump(db);
    assert.throws(() => migrate(db), /0022_curriculum_tree desfeita[\s\S]*lesson_blocks aponta para lessons inexistente/); assert.equal(dump(db), before); assert.equal((db.prepare('PRAGMA foreign_keys').get() as any).foreign_keys, 1); db.close();
  });
  it('volta: a cópia feita antes de migrar tem exatamente o banco antigo', () => {
    const { db, dir } = old(); const before = dump(db); assert.deepEqual(pendingOnExisting(db), ['0022_curriculum_tree', '0023_answer_registry', '0024_content_links', '0025_content_engine', '0026_engine_history', '0027_content_packages', '0028_interactive_lessons']); const name = backupBeforeMigration(db, dir, '0022_curriculum_tree'); migrate(db); assert.deepEqual(pendingOnExisting(db), []); db.close();
    const f = path.join(dir, name); assert.equal(fs.statSync(f).mode & 0o777, 0o600); const copy = openDb(f); assert.equal(dump(copy), before); copy.close();
    assert.deepEqual(pendingOnExisting(openDb(':memory:')), [], 'banco novo não gera cópia');
  });
});
