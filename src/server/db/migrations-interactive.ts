/** Aulas com áudio e animação, todos os tipos de questão, atividades e trilhas vindas de pacote. */
import type { Migration } from './migrations';

export const interactiveLessons: Migration = {
  id: '0028_interactive_lessons',
  rebuild: true,
  sql: `
    -- Questão que não é de múltipla escolha: o objeto Interaction (shared/interactions.ts), com o gabarito. Nula = múltipla escolha.
    ALTER TABLE questions ADD COLUMN interaction TEXT CHECK (interaction IS NULL OR json_valid(interaction));
    INSERT INTO answer_formats VALUES ('multiple_select', 'Várias corretas'), ('short_text', 'Resposta curta');

    -- Atividade é uma lição de prática: mesma trilha, mesmas tentativas, mesmo XP. Só muda o nome que o aluno vê.
    ALTER TABLE lessons ADD COLUMN role TEXT NOT NULL DEFAULT 'lesson' CHECK (role IN ('lesson', 'activity'));
    -- Questões de OUTRAS lições que a atividade reaproveita. A questão continua sendo uma só: revisão e histórico não se duplicam.
    CREATE TABLE lesson_shared_questions (
      lesson_id   INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id),
      position    INTEGER NOT NULL,
      PRIMARY KEY (lesson_id, question_id)
    );
    CREATE INDEX idx_shared_question ON lesson_shared_questions (question_id);
    -- As questões de uma lição, próprias e reaproveitadas. Quem monta ou conta o questionário lê daqui.
    CREATE VIEW lesson_questions AS
      SELECT lesson_id, id AS question_id, position FROM questions
      UNION ALL SELECT s.lesson_id, s.question_id, 100000 + s.position FROM lesson_shared_questions s JOIN questions q ON q.id = s.question_id WHERE q.lesson_id <> s.lesson_id;

    CREATE TABLE audio_files (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      sha256     TEXT    NOT NULL UNIQUE,
      mime       TEXT    NOT NULL CHECK (mime IN ('audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav')),
      size       INTEGER NOT NULL CHECK (size BETWEEN 1 AND 10485760),
      data       BLOB    NOT NULL,
      title      TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT    NOT NULL
    );

    -- Blocos de aula: entram áudio e animação, com os dados próprios em JSON.
    CREATE TABLE lesson_blocks_new (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      position  INTEGER NOT NULL,
      kind      TEXT    NOT NULL CHECK (kind IN ('text', 'example', 'callout', 'image', 'audio', 'animation')),
      body      TEXT    NOT NULL DEFAULT '',
      media_id  INTEGER REFERENCES media(id),
      data      TEXT    CHECK (data IS NULL OR json_valid(data)),
      UNIQUE (lesson_id, position),
      CHECK ((kind = 'image') = (media_id IS NOT NULL)),
      CHECK ((kind IN ('audio', 'animation')) = (data IS NOT NULL))
    );
    INSERT INTO lesson_blocks_new (id, lesson_id, position, kind, body, media_id) SELECT id, lesson_id, position, kind, body, media_id FROM lesson_blocks;
    DROP TABLE lesson_blocks; ALTER TABLE lesson_blocks_new RENAME TO lesson_blocks;
    -- Que áudios cada lição usa: decide o que o aluno pode baixar.
    CREATE TABLE lesson_audio (lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, audio_id INTEGER NOT NULL REFERENCES audio_files(id), PRIMARY KEY (lesson_id, audio_id));

    -- Pacotes: avaliações entram como simulado, e atividade/avaliação guarda que questões do pacote espera.
    CREATE TABLE package_items_new (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      package_ref     INTEGER NOT NULL REFERENCES content_packages(id),
      content_id      TEXT    NOT NULL,
      entity_type     TEXT    NOT NULL CHECK (entity_type IN ('lesson', 'question', 'exam')),
      entity_id       INTEGER,
      revision_id     INTEGER REFERENCES cms_revisions(id),
      import_id       INTEGER NOT NULL REFERENCES package_imports(id),
      content_version TEXT    NOT NULL,
      hash            TEXT    NOT NULL,
      data            TEXT    NOT NULL CHECK (json_valid(data)),
      lesson_content_id TEXT,
      question_refs   TEXT    CHECK (question_refs IS NULL OR json_valid(question_refs)), -- content_ids, na ordem
      after_content_id TEXT,                                                               -- atividade: entra na trilha logo depois desta aula
      UNIQUE (package_ref, content_id)
    );
    INSERT INTO package_items_new (id, package_ref, content_id, entity_type, entity_id, revision_id, import_id, content_version, hash, data, lesson_content_id)
      SELECT id, package_ref, content_id, entity_type, entity_id, revision_id, import_id, content_version, hash, data, lesson_content_id FROM package_items;
    DROP TABLE package_items; ALTER TABLE package_items_new RENAME TO package_items;
    CREATE INDEX idx_package_items_revision ON package_items (revision_id);
    CREATE INDEX idx_package_items_entity ON package_items (entity_type, entity_id);

    -- Trilha do pacote aplicada a um objetivo, com o que havia antes (para desfazer).
    CREATE TABLE package_paths (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      package_ref  INTEGER NOT NULL REFERENCES content_packages(id),
      content_id   TEXT    NOT NULL,
      import_id    INTEGER NOT NULL REFERENCES package_imports(id),
      goal_id      INTEGER NOT NULL REFERENCES goals(id),
      path_id      INTEGER NOT NULL REFERENCES learning_paths(id),
      mode         TEXT    NOT NULL CHECK (mode IN ('merge', 'replace')),
      path_version INTEGER NOT NULL,           -- versão da trilha logo depois de aplicar: se mudou, desfazer apagaria trabalho de alguém
      previous_path_id INTEGER REFERENCES learning_paths(id),
      previous_plan TEXT   CHECK (previous_plan IS NULL OR json_valid(previous_plan)),
      applied_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      applied_at   TEXT    NOT NULL,
      undone_at    TEXT
    );
    CREATE INDEX idx_package_paths ON package_paths (package_ref, content_id, id);
  `,
};
