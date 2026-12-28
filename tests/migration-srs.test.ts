import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { seedLegacyContent } from './helpers';

/** Até a última migração em que estas tabelas existiam com estes nomes. A passagem para o registro único é testada em structure-migration. */
const OLD = migrations.filter((m) => m.id < '0022');
const rows = (db: ReturnType<typeof openDb>, sql: string) => db.prepare(sql).all().map((r) => ({ ...(r as any) }));

describe('migração 0006: das caixas de Leitner para estabilidade', () => {
  it('converte as caixas em estabilidade equivalente, preserva datas, ids e vínculos', () => {
    const db = openDb(':memory:');
    migrate(db, migrations.slice(0, 5)); // estado anterior à 0006
    seedLegacyContent(db);
    db.prepare("INSERT INTO users (email, name, password_hash, timezone) VALUES ('m@x.co','M','x','UTC')").run();
    const qs = db.prepare('SELECT id FROM questions ORDER BY id LIMIT 7').all() as { id: number }[];

    // uma questão em cada caixa 0..5 (+ uma repetida em lapses) com datas distintas
    qs.slice(0, 6).forEach((q, box) => {
      db.prepare(
        `INSERT INTO review_items (user_id, question_id, box, due_date, lapses, updated_at)
         VALUES (1, ?, ?, ?, ?, '2026-11-20T10:00:00.000Z')`,
      ).run(q.id, box, `2026-12-0${box + 1}`, box === 0 ? 2 : 0);
    });
    db.prepare(
      `INSERT INTO review_answers (id, user_id, question_id, local_date, selected_position, is_correct,
                                   box_before, box_after, due_date_after, xp_earned, answered_at)
       VALUES (41, 1, ?, '2026-11-20', 0, 1, 2, 3, '2026-12-04', 5, '2026-11-20T10:00:00.000Z')`,
    ).run(qs[2]!.id);
    db.prepare("INSERT INTO xp_events (user_id, kind, ref_id, amount) VALUES (1, 'review_correct', 41, 5)").run();
    db.prepare(
      `INSERT INTO answer_events (user_id, question_id, topic_id, source, source_id, is_correct, difficulty, local_date, answered_at)
       SELECT 1, ?, l.topic_id, 'review', 41, 1, q.difficulty, '2026-11-20', '2026-11-20T10:00:00.000Z'
         FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.id = ?`,
    ).run(qs[2]!.id, qs[2]!.id);

    assert.deepEqual(migrate(db, OLD).applied.slice(0, 1), ['0006_adaptive_srs']);

    const items = rows(db, 'SELECT question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on FROM review_items ORDER BY question_id');
    assert.deepEqual(items.map((i) => [i.stability, i.interval_days]), [[1, 1], [3, 3], [7, 7], [14, 14], [30, 30], [60, 60]]);
    assert.deepEqual(items.map((i) => i.due_date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']); // nenhuma data mudou
    assert.deepEqual(items.map((i) => i.lapses), [2, 0, 0, 0, 0, 0]);
    assert.ok(items.every((i) => i.last_reviewed_on === '2026-11-20' && i.reps === 1));

    const [ra] = rows(db, 'SELECT * FROM review_answers');
    assert.deepEqual(
      [ra.id, ra.stability_before, ra.stability_after, ra.interval_after, ra.due_date_after, ra.xp_earned],
      [41, 7, 14, 14, '2026-12-04', 5],
    );
    // vínculos por id intactos: XP e evento pedagógico ainda apontam para a mesma resposta
    assert.equal(rows(db, "SELECT COUNT(*) c FROM xp_events WHERE kind='review_correct' AND ref_id=41")[0].c, 1);
    assert.equal(rows(db, "SELECT COUNT(*) c FROM answer_events WHERE source='review' AND source_id=41")[0].c, 1);

    // novas respostas continuam numeradas depois de 41 (AUTOINCREMENT preservado)
    db.prepare(
      `INSERT INTO review_answers (user_id, question_id, local_date, selected_position, is_correct, stability_before, stability_after, interval_after, due_date_after)
       VALUES (1, ?, '2026-11-21', 0, 0, 1, 1, 1, '2026-11-22')`,
    ).run(qs[6]!.id);
    assert.ok(rows(db, 'SELECT MAX(id) m FROM review_answers')[0].m > 41);

    // restrições novas valem; tabela de observações existe; idempotente
    assert.throws(() => db.prepare("INSERT INTO review_items (user_id, question_id, stability, interval_days, due_date, last_reviewed_on) VALUES (1, ?, 0, 1, 'x', 'x')").run(qs[6]!.id), /CHECK/);
    assert.equal(rows(db, 'SELECT COUNT(*) c FROM srs_observations')[0].c, 0);
    assert.deepEqual(migrate(db, OLD).applied, []);
    db.close();
  });
});
