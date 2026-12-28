import type { DatabaseSync } from 'node:sqlite';
import { interactiveLessons } from './migrations-interactive';
import { contentPackages } from './migrations-packages';
import { contentEngine, engineHistory } from './migrations-engine';
import { answerRegistry, contentLinks, curriculumTree } from './migrations-structure';

export interface Migration {
  /** Prefixo numérico garante a ordem. Nunca edite uma migração já publicada: crie outra. */
  id: string;
  sql: string;
  /**
   * Recria tabelas que outras referenciam: roda com as chaves estrangeiras desligadas (procedimento oficial do SQLite;
   * ligadas, apagar a tabela antiga apagaria em cascata) e só confirma se `foreign_key_check` não achar nada quebrado.
   */
  rebuild?: boolean;
  /** Conferência dentro da transação. Qualquer problema devolvido desfaz a migração inteira. */
  verify?: (db: DatabaseSync) => string[];
}

export const migrations: Migration[] = [
  {
    id: '0001_users_sessions',
    sql: `
      CREATE TABLE users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        name          TEXT    NOT NULL,
        password_hash TEXT    NOT NULL,
        timezone      TEXT    NOT NULL DEFAULT 'America/Sao_Paulo',
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      -- Guardamos apenas o hash SHA-256 do token: vazamento do banco não vaza sessões ativas.
      CREATE TABLE sessions (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT    NOT NULL UNIQUE,
        expires_at TEXT    NOT NULL,
        created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX idx_sessions_user ON sessions(user_id);
    `,
  },
  {
    id: '0002_content_goals',
    sql: `
      -- Objetivos que o estudante pode escolher (ENEM, vestibulares, concursos...).
      -- available = 0 aparece como "em breve" e não pode ser selecionado.
      CREATE TABLE goals (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        slug        TEXT    NOT NULL UNIQUE,
        name        TEXT    NOT NULL,
        description TEXT    NOT NULL,
        available   INTEGER NOT NULL DEFAULT 0 CHECK (available IN (0, 1)),
        position    INTEGER NOT NULL
      );

      -- Matrícula do usuário em um objetivo. No MVP só um objetivo ativo por vez; o progresso
      -- (lições, XP, revisões) pertence ao usuário, então trocar de objetivo não o apaga.
      CREATE TABLE user_goals (
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        goal_id       INTEGER NOT NULL REFERENCES goals(id),
        daily_minutes INTEGER NOT NULL CHECK (daily_minutes IN (5, 10, 20)),
        exam_date     TEXT CHECK (exam_date IS NULL OR exam_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (user_id, goal_id)
      );
      CREATE UNIQUE INDEX idx_user_goals_one_active ON user_goals(user_id) WHERE active = 1;

      CREATE TABLE subjects (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id  INTEGER NOT NULL REFERENCES goals(id),
        slug     TEXT    NOT NULL,
        name     TEXT    NOT NULL,
        position INTEGER NOT NULL,
        UNIQUE (goal_id, slug)
      );

      -- Tópico = uma "estrela" da trilha. prerequisite_topic_id define o desbloqueio.
      CREATE TABLE topics (
        id                    INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id            INTEGER NOT NULL REFERENCES subjects(id),
        slug                  TEXT    NOT NULL,
        name                  TEXT    NOT NULL,
        description           TEXT    NOT NULL,
        position              INTEGER NOT NULL,
        prerequisite_topic_id INTEGER REFERENCES topics(id),
        UNIQUE (subject_id, slug)
      );

      CREATE TABLE lessons (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        topic_id  INTEGER NOT NULL REFERENCES topics(id),
        slug      TEXT    NOT NULL,
        title     TEXT    NOT NULL,
        summary   TEXT    NOT NULL,
        position  INTEGER NOT NULL,
        xp_reward INTEGER NOT NULL DEFAULT 20 CHECK (xp_reward >= 0),
        UNIQUE (topic_id, slug)
      );

      -- "key" é o identificador estável usado pelo seed para atualizar sem duplicar.
      CREATE TABLE questions (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        key         TEXT    NOT NULL UNIQUE,
        lesson_id   INTEGER NOT NULL REFERENCES lessons(id),
        position    INTEGER NOT NULL,
        prompt      TEXT    NOT NULL,
        explanation TEXT    NOT NULL,
        difficulty  TEXT    NOT NULL CHECK (difficulty IN ('facil', 'medio', 'dificil')),
        source      TEXT    NOT NULL,
        UNIQUE (lesson_id, position)
      );

      -- Respostas guardam a POSIÇÃO escolhida (não o id da opção), então reescrever as
      -- opções de uma questão no seed nunca quebra o histórico de quem já respondeu.
      CREATE TABLE question_options (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        position    INTEGER NOT NULL,
        label       TEXT    NOT NULL,
        is_correct  INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        UNIQUE (question_id, position)
      );
      -- No máximo uma opção correta por questão, garantido pelo banco.
      CREATE UNIQUE INDEX idx_one_correct_option ON question_options(question_id) WHERE is_correct = 1;
    `,
  },
  {
    id: '0003_attempts_xp',
    sql: `
      -- Uma tentativa = o aluno percorrendo uma lição do começo ao fim.
      CREATE TABLE lesson_attempts (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lesson_id     INTEGER NOT NULL REFERENCES lessons(id),
        started_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        finished_at   TEXT,
        correct_count INTEGER,
        total         INTEGER,
        passed        INTEGER CHECK (passed IN (0, 1)),
        xp_answers    INTEGER NOT NULL DEFAULT 0,
        xp_bonus      INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_attempts_user_lesson ON lesson_attempts(user_id, lesson_id);
      -- No máximo uma tentativa ABERTA por usuário e lição: iniciar de novo retoma a aberta.
      CREATE UNIQUE INDEX idx_attempts_one_open ON lesson_attempts(user_id, lesson_id) WHERE finished_at IS NULL;

      CREATE TABLE attempt_answers (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_id        INTEGER NOT NULL REFERENCES lesson_attempts(id) ON DELETE CASCADE,
        question_id       INTEGER NOT NULL REFERENCES questions(id),
        selected_position INTEGER NOT NULL,
        is_correct        INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        xp_earned         INTEGER NOT NULL DEFAULT 0,
        answered_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (attempt_id, question_id)
      );

      -- Resumo por usuário e lição. completed_at só é preenchido na primeira aprovação.
      CREATE TABLE user_lesson_progress (
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lesson_id    INTEGER NOT NULL REFERENCES lessons(id),
        best_percent INTEGER NOT NULL CHECK (best_percent BETWEEN 0 AND 100),
        attempts     INTEGER NOT NULL DEFAULT 1,
        completed_at TEXT,
        PRIMARY KEY (user_id, lesson_id)
      );

      -- Razão única de cada ponto de XP. UNIQUE(user_id, kind, ref_id) é o que impede "farmar"
      -- XP: a mesma questão (ou lição) só rende uma vez por usuário, mesmo sob requisições
      -- repetidas ou concorrentes.
      CREATE TABLE xp_events (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind       TEXT    NOT NULL,
        ref_id     INTEGER NOT NULL,
        amount     INTEGER NOT NULL CHECK (amount > 0),
        created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (user_id, kind, ref_id)
      );
      CREATE INDEX idx_xp_user_time ON xp_events(user_id, created_at);
    `,
  },
  {
    id: '0004_review_study_days',
    sql: `
      -- Item de revisão: toda questão respondida entra aqui. 'box' é a caixa de Leitner (0..5);
      -- due_date é um dia de calendário NO FUSO DO ALUNO (YYYY-MM-DD), não um instante.
      CREATE TABLE review_items (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id INTEGER NOT NULL REFERENCES questions(id),
        box         INTEGER NOT NULL CHECK (box BETWEEN 0 AND 5),
        due_date    TEXT    NOT NULL,
        lapses      INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (user_id, question_id)
      );
      CREATE INDEX idx_review_due ON review_items(user_id, due_date);

      -- Respostas dadas na sessão de revisão. UNIQUE(user, questão, dia) torna o reenvio
      -- idempotente e impede responder a mesma revisão duas vezes no mesmo dia.
      CREATE TABLE review_answers (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id       INTEGER NOT NULL REFERENCES questions(id),
        local_date        TEXT    NOT NULL,
        selected_position INTEGER NOT NULL,
        is_correct        INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        box_before        INTEGER NOT NULL,
        box_after         INTEGER NOT NULL,
        due_date_after    TEXT    NOT NULL,
        xp_earned         INTEGER NOT NULL DEFAULT 0,
        answered_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (user_id, question_id, local_date)
      );

      -- Questões respondidas por dia (lição ou revisão). Base da meta diária e da sequência.
      CREATE TABLE study_days (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day     TEXT    NOT NULL,
        answers INTEGER NOT NULL CHECK (answers > 0),
        PRIMARY KEY (user_id, day)
      );
    `,
  },
  {
    id: '0005_answer_events',
    sql: `
      -- Registro único e SÓ DE ACRÉSCIMO de toda resposta (lição ou revisão). É a base de todos os
      -- indicadores pedagógicos: eles são calculados a partir daqui, nunca gravados como verdade.
      -- difficulty é um instantâneo: reeditar a questão no seed não reescreve o histórico.
      -- confidence e elapsed_ms são informados pelo cliente (opcionais, NÃO verificados): sinais
      -- fracos, nunca usados para conceder XP.
      CREATE TABLE answer_events (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id   INTEGER NOT NULL REFERENCES questions(id),
        topic_id      INTEGER NOT NULL REFERENCES topics(id),
        source        TEXT    NOT NULL CHECK (source IN ('lesson', 'review')),
        source_id     INTEGER NOT NULL,
        is_correct    INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        difficulty    TEXT    NOT NULL CHECK (difficulty IN ('facil', 'medio', 'dificil')),
        confidence    TEXT    CHECK (confidence IN ('chute', 'duvida', 'certeza')),
        elapsed_ms    INTEGER CHECK (elapsed_ms BETWEEN 0 AND 3600000),
        local_date    TEXT    NOT NULL,
        answered_at   TEXT    NOT NULL,
        prev_event_at TEXT,
        UNIQUE (source, source_id)
      );
      CREATE INDEX idx_events_user_topic ON answer_events(user_id, topic_id, answered_at);
      CREATE INDEX idx_events_user_question ON answer_events(user_id, question_id, answered_at);

      -- Preenche o histórico anterior a esta migração. Limitação: o dia local de respostas
      -- antigas é aproximado pela data UTC (o fuso do aluno não é aplicável em SQL puro).
      INSERT INTO answer_events (user_id, question_id, topic_id, source, source_id, is_correct, difficulty,
                                 local_date, answered_at)
      SELECT user_id, question_id, topic_id, source, source_id, is_correct, difficulty, substr(answered_at, 1, 10), answered_at
        FROM (
          SELECT a.user_id, aa.question_id, l.topic_id, 'lesson' AS source, aa.id AS source_id,
                 aa.is_correct, q.difficulty, aa.answered_at
            FROM attempt_answers aa
            JOIN lesson_attempts a ON a.id = aa.attempt_id
            JOIN questions q ON q.id = aa.question_id
            JOIN lessons l ON l.id = q.lesson_id
          UNION ALL
          SELECT ra.user_id, ra.question_id, l.topic_id, 'review', ra.id, ra.is_correct, q.difficulty, ra.answered_at
            FROM review_answers ra
            JOIN questions q ON q.id = ra.question_id
            JOIN lessons l ON l.id = q.lesson_id
        )
       ORDER BY answered_at, source, source_id;

      UPDATE answer_events SET prev_event_at = (
        SELECT MAX(p.answered_at) FROM answer_events p
         WHERE p.user_id = answer_events.user_id AND p.question_id = answer_events.question_id
           AND (p.answered_at < answer_events.answered_at
                OR (p.answered_at = answer_events.answered_at AND p.id < answer_events.id))
      );
    `,
  },
  {
    id: '0006_adaptive_srs',
    sql: `
      -- Das caixas fixas (box 0..5) para estabilidade por item, em dias. As caixas antigas valiam
      -- 1/3/7/14/30/60 dias: viram a estabilidade inicial, então nenhuma data de revisão muda.
      CREATE TABLE review_items_v2 (
        user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id      INTEGER NOT NULL REFERENCES questions(id),
        stability        REAL    NOT NULL CHECK (stability > 0),
        interval_days    INTEGER NOT NULL CHECK (interval_days >= 1),
        due_date         TEXT    NOT NULL,
        lapses           INTEGER NOT NULL DEFAULT 0,
        reps             INTEGER NOT NULL DEFAULT 1,
        last_reviewed_on TEXT    NOT NULL,
        updated_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (user_id, question_id)
      );
      INSERT INTO review_items_v2 (user_id, question_id, stability, interval_days, due_date, lapses, reps, last_reviewed_on, updated_at)
      SELECT user_id, question_id,
             CASE box WHEN 0 THEN 1.0 WHEN 1 THEN 3.0 WHEN 2 THEN 7.0 WHEN 3 THEN 14.0 WHEN 4 THEN 30.0 ELSE 60.0 END,
             CASE box WHEN 0 THEN 1 WHEN 1 THEN 3 WHEN 2 THEN 7 WHEN 3 THEN 14 WHEN 4 THEN 30 ELSE 60 END,
             due_date, lapses, 1, substr(updated_at, 1, 10), updated_at
        FROM review_items;
      DROP TABLE review_items;
      ALTER TABLE review_items_v2 RENAME TO review_items;
      CREATE INDEX idx_review_due ON review_items(user_id, due_date);

      CREATE TABLE review_answers_v2 (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id       INTEGER NOT NULL REFERENCES questions(id),
        local_date        TEXT    NOT NULL,
        selected_position INTEGER NOT NULL,
        is_correct        INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        stability_before  REAL    NOT NULL,
        stability_after   REAL    NOT NULL,
        interval_after    INTEGER NOT NULL,
        due_date_after    TEXT    NOT NULL,
        xp_earned         INTEGER NOT NULL DEFAULT 0,
        answered_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (user_id, question_id, local_date)
      );
      INSERT INTO review_answers_v2 (id, user_id, question_id, local_date, selected_position, is_correct,
                                     stability_before, stability_after, interval_after, due_date_after, xp_earned, answered_at)
      SELECT id, user_id, question_id, local_date, selected_position, is_correct,
             CASE box_before WHEN 0 THEN 1.0 WHEN 1 THEN 3.0 WHEN 2 THEN 7.0 WHEN 3 THEN 14.0 WHEN 4 THEN 30.0 ELSE 60.0 END,
             CASE box_after  WHEN 0 THEN 1.0 WHEN 1 THEN 3.0 WHEN 2 THEN 7.0 WHEN 3 THEN 14.0 WHEN 4 THEN 30.0 ELSE 60.0 END,
             CASE box_after  WHEN 0 THEN 1 WHEN 1 THEN 3 WHEN 2 THEN 7 WHEN 3 THEN 14 WHEN 4 THEN 30 ELSE 60 END,
             due_date_after, xp_earned, answered_at
        FROM review_answers;
      DROP TABLE review_answers;
      ALTER TABLE review_answers_v2 RENAME TO review_answers;

      -- Observações para personalizar os intervalos: cada reencontro com uma questão já agendada
      -- (primeiro contato do dia), com o que o modelo previa e o que de fato aconteceu.
      -- Acerto declarado como "chute" NÃO entra: não é evidência de lembrança.
      CREATE TABLE srs_observations (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id      INTEGER NOT NULL REFERENCES questions(id),
        local_date       TEXT    NOT NULL,
        elapsed_days     INTEGER NOT NULL CHECK (elapsed_days >= 1),
        stability_before REAL    NOT NULL CHECK (stability_before > 0),
        retrievability   REAL    NOT NULL,
        is_correct       INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        UNIQUE (user_id, question_id, local_date)
      );
      CREATE INDEX idx_srs_obs_user ON srs_observations(user_id);
    `,
  },
  {
    id: '0007_roles_audit',
    sql: `
      -- Papel único por usuário. Todos os usuários existentes continuam 'student'.
      -- Contas de equipe (qualquer outro papel) nascem por script local ou pela API administrativa.
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'student'
        CHECK (role IN ('student', 'teacher', 'reviewer', 'editor', 'admin', 'superadmin'));
      ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1));
      ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0
        CHECK (must_change_password IN (0, 1));
      CREATE INDEX idx_users_role ON users(role);

      -- Trilha de auditoria SOMENTE DE ACRÉSCIMO, garantida pelo banco (não só pelo código).
      -- Privacidade: guarda ids e papéis, nunca e-mail, nome ou senha. Assim a exclusão de uma
      -- conta (LGPD) não deixa dado pessoal para trás nesta tabela.
      CREATE TABLE audit_log (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id    INTEGER,
        actor_label TEXT    NOT NULL,
        action      TEXT    NOT NULL,
        target_type TEXT,
        target_id   INTEGER,
        detail      TEXT,
        at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX idx_audit_at ON audit_log(at);
      CREATE INDEX idx_audit_action ON audit_log(action, at);
      CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'audit_log é somente de acréscimo'); END;
      CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'audit_log é somente de acréscimo'); END;
    `,
  },
  {
    id: '0008_cms_revisions',
    sql: `
      -- As tabelas existentes passam a ser a versão PUBLICADA (o que o aluno vê). O trabalho em
      -- andamento (rascunho, em revisão, aprovado) vive em cms_revisions e só vira conteúdo ao publicar.
      -- Estado "vivo" de uma lição/questão: published | archived. Arquivar tira do aluno sem apagar
      -- (há progresso apontando para elas).
      ALTER TABLE lessons ADD COLUMN status TEXT NOT NULL DEFAULT 'published'
        CHECK (status IN ('published', 'archived'));
      ALTER TABLE lessons ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      -- 1 = o CMS já mexeu nesta lição (e nas suas questões): o seed deixa de sobrescrevê-la.
      ALTER TABLE lessons ADD COLUMN cms_locked INTEGER NOT NULL DEFAULT 0 CHECK (cms_locked IN (0, 1));
      ALTER TABLE questions ADD COLUMN status TEXT NOT NULL DEFAULT 'published'
        CHECK (status IN ('published', 'archived'));
      ALTER TABLE questions ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

      CREATE TABLE cms_revisions (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type       TEXT    NOT NULL CHECK (entity_type IN ('lesson', 'question')),
        -- NULL = entidade nova, ainda não publicada (sem linha viva). Sem FK: tabela polimórfica.
        entity_id         INTEGER,
        status            TEXT    NOT NULL CHECK (status IN
                            ('draft', 'in_review', 'approved', 'published', 'superseded', 'discarded')),
        data              TEXT    NOT NULL CHECK (json_valid(data)),
        note              TEXT,
        review_note       TEXT,
        -- Quem editou por último; NULL = carga inicial (migração/seed).
        author_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewer_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
        publisher_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
        published_version INTEGER,
        created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        submitted_at      TEXT,
        reviewed_at       TEXT,
        published_at      TEXT,
        -- Ninguém aprova o que escreveu, garantido pelo banco.
        CHECK (reviewer_id IS NULL OR author_id IS NULL OR reviewer_id <> author_id)
      );
      CREATE INDEX idx_cms_rev_entity ON cms_revisions(entity_type, entity_id);
      CREATE INDEX idx_cms_rev_status ON cms_revisions(status, updated_at);
      -- No máximo uma revisão em aberto por entidade.
      CREATE UNIQUE INDEX idx_cms_one_open ON cms_revisions(entity_type, entity_id)
        WHERE entity_id IS NOT NULL AND status IN ('draft', 'in_review', 'approved');
      -- No máximo uma revisão publicada (corrente) por entidade.
      CREATE UNIQUE INDEX idx_cms_one_published ON cms_revisions(entity_type, entity_id)
        WHERE entity_id IS NOT NULL AND status = 'published';

      -- Todo conteúdo existente vira a versão publicada v1 (sem autor: carga inicial).
      INSERT INTO cms_revisions (entity_type, entity_id, status, data, published_version, published_at)
      SELECT 'lesson', l.id, 'published',
             json_object('topicId', l.topic_id, 'title', l.title, 'summary', l.summary, 'xpReward', l.xp_reward),
             1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        FROM lessons l;
      INSERT INTO cms_revisions (entity_type, entity_id, status, data, published_version, published_at)
      SELECT 'question', q.id, 'published',
             json_object(
               'lessonId', q.lesson_id, 'prompt', q.prompt, 'explanation', q.explanation,
               'difficulty', q.difficulty, 'source', q.source,
               'options', json((SELECT json_group_array(label) FROM
                                 (SELECT label FROM question_options WHERE question_id = q.id ORDER BY position))),
               'correct', (SELECT position FROM question_options WHERE question_id = q.id AND is_correct = 1)),
             1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        FROM questions q;
    `,
  },
  {
    id: '0009_cms_taxonomy_media',
    sql: `
      -- Bancos de questões (origem). Questão oficial só é publicável com banco+ano e direitos
      -- resolvidos (rights_status): o sistema nunca presume que pode usar prova oficial.
      CREATE TABLE question_banks (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        slug          TEXT NOT NULL UNIQUE,
        name          TEXT NOT NULL,
        kind          TEXT NOT NULL CHECK (kind IN ('authorial', 'official', 'licensed')),
        institution   TEXT,
        rights_status TEXT NOT NULL DEFAULT 'unverified'
                        CHECK (rights_status IN ('unverified', 'cleared', 'authorial', 'licensed')),
        notes         TEXT,
        created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      INSERT INTO question_banks (slug, name, kind, rights_status, notes)
      VALUES ('autoral-studium', 'Autoral STUDIUM', 'authorial', 'authorial',
              'Questões escritas para o STUDIUM; ainda exigem revisão pedagógica humana.');

      ALTER TABLE questions ADD COLUMN origin TEXT NOT NULL DEFAULT 'authorial'
        CHECK (origin IN ('authorial', 'official', 'adapted'));
      ALTER TABLE questions ADD COLUMN bank_id INTEGER REFERENCES question_banks(id);
      ALTER TABLE questions ADD COLUMN year INTEGER CHECK (year IS NULL OR (year BETWEEN 1900 AND 2100));
      UPDATE questions SET bank_id = (SELECT id FROM question_banks WHERE slug = 'autoral-studium');

      -- Referências bibliográficas/normativas. Só entram em conteúdo publicado depois de
      -- verificadas por uma pessoa (verified_by/verified_at).
      CREATE TABLE content_references (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        title       TEXT NOT NULL,
        kind        TEXT NOT NULL CHECK (kind IN ('book', 'article', 'law', 'site', 'exam', 'other')),
        url         TEXT,
        author      TEXT,
        year        INTEGER,
        verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        verified_at TEXT,
        created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE question_references (
        question_id  INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        reference_id INTEGER NOT NULL REFERENCES content_references(id),
        PRIMARY KEY (question_id, reference_id)
      );

      -- Imagens: BLOB no SQLite (<= 2 MB, PNG/JPEG/WebP validados pelo conteúdo; SVG recusado).
      CREATE TABLE media (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        sha256     TEXT NOT NULL UNIQUE,
        mime       TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
        size       INTEGER NOT NULL CHECK (size BETWEEN 1 AND 2097152),
        data       BLOB NOT NULL,
        alt        TEXT NOT NULL CHECK (length(alt) BETWEEN 1 AND 200),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      -- Corpo da aula em blocos ordenados (Markdown sanitizado no cliente; o servidor também recusa HTML perigoso).
      CREATE TABLE lesson_blocks (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        position  INTEGER NOT NULL,
        kind      TEXT NOT NULL CHECK (kind IN ('text', 'example', 'callout', 'image')),
        body      TEXT NOT NULL DEFAULT '',
        media_id  INTEGER REFERENCES media(id),
        UNIQUE (lesson_id, position),
        CHECK ((kind = 'image') = (media_id IS NOT NULL))
      );

      -- As cópias publicadas v1 ganham os campos novos (mesmo formato do instantâneo do código).
      UPDATE cms_revisions
         SET data = json_set(data, '$.origin', 'authorial',
                                   '$.bankId', (SELECT id FROM question_banks WHERE slug = 'autoral-studium'),
                                   '$.year', NULL, '$.referenceIds', json('[]'))
       WHERE entity_type = 'question';
      UPDATE cms_revisions SET data = json_set(data, '$.blocks', json('[]')) WHERE entity_type = 'lesson';
    `,
  },
  {
    id: '0010_teacher_subjects',
    sql: `
      -- Professor só rascunha nas disciplinas que lhe foram atribuídas por um administrador.
      CREATE TABLE teacher_subjects (
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        PRIMARY KEY (user_id, subject_id)
      );
    `,
  },
  {
    id: '0011_import_batches',
    sql: `
      -- Rastreabilidade de importações: cada lote guarda quem, quando e o hash do arquivo.
      CREATE TABLE import_batches (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        filename   TEXT,
        format     TEXT NOT NULL CHECK (format IN ('csv', 'xlsx')),
        rows       INTEGER NOT NULL,
        sha256     TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      ALTER TABLE cms_revisions ADD COLUMN import_batch_id INTEGER REFERENCES import_batches(id);
      CREATE INDEX idx_cms_rev_batch ON cms_revisions(import_batch_id);
    `,
  },
  {
    id: '0012_exams',
    sql: `
      -- Simulados: conjunto ORDENADO de questões já publicadas. Entram no CMS como terceiro tipo de
      -- entidade (mesmo fluxo: rascunho → revisão → aprovação → publicação). O CHECK de
      -- cms_revisions.entity_type não pode ser alterado no SQLite: a tabela é recriada com os mesmos dados.
      CREATE TABLE exams (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        title            TEXT    NOT NULL,
        description      TEXT    NOT NULL,
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 360),
        status           TEXT    NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'archived')),
        version          INTEGER NOT NULL DEFAULT 1,
        created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE exam_questions (
        exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        position    INTEGER NOT NULL CHECK (position >= 0),
        question_id INTEGER NOT NULL REFERENCES questions(id),
        PRIMARY KEY (exam_id, position),
        UNIQUE (exam_id, question_id)
      );
      CREATE INDEX idx_exam_questions_question ON exam_questions(question_id);

      CREATE TABLE cms_revisions_new (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type       TEXT    NOT NULL CHECK (entity_type IN ('lesson', 'question', 'exam')),
        entity_id         INTEGER,
        status            TEXT    NOT NULL CHECK (status IN
                            ('draft', 'in_review', 'approved', 'published', 'superseded', 'discarded')),
        data              TEXT    NOT NULL CHECK (json_valid(data)),
        note              TEXT,
        review_note       TEXT,
        author_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewer_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
        publisher_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
        published_version INTEGER,
        created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        submitted_at      TEXT,
        reviewed_at       TEXT,
        published_at      TEXT,
        import_batch_id   INTEGER REFERENCES import_batches(id),
        CHECK (reviewer_id IS NULL OR author_id IS NULL OR reviewer_id <> author_id)
      );
      INSERT INTO cms_revisions_new
        (id, entity_type, entity_id, status, data, note, review_note, author_id, reviewer_id, publisher_id,
         published_version, created_at, updated_at, submitted_at, reviewed_at, published_at, import_batch_id)
      SELECT id, entity_type, entity_id, status, data, note, review_note, author_id, reviewer_id, publisher_id,
         published_version, created_at, updated_at, submitted_at, reviewed_at, published_at, import_batch_id
        FROM cms_revisions;
      DROP TABLE cms_revisions;
      ALTER TABLE cms_revisions_new RENAME TO cms_revisions;
      CREATE INDEX idx_cms_rev_entity ON cms_revisions(entity_type, entity_id);
      CREATE INDEX idx_cms_rev_status ON cms_revisions(status, updated_at);
      CREATE UNIQUE INDEX idx_cms_one_open ON cms_revisions(entity_type, entity_id)
        WHERE entity_id IS NOT NULL AND status IN ('draft', 'in_review', 'approved');
      CREATE UNIQUE INDEX idx_cms_one_published ON cms_revisions(entity_type, entity_id)
        WHERE entity_id IS NOT NULL AND status = 'published';
      CREATE INDEX idx_cms_rev_batch ON cms_revisions(import_batch_id);
    `,
  },
  {
    id: '0013_billing',
    sql: `
      -- Catálogo de preços VERSIONADO e só de acréscimo: mudar preço = nova linha (a anterior recebe valid_until).
      -- Quem já assinou continua ligado ao price_id que viu no checkout. Valores em centavos (inteiro).
      CREATE TABLE prices (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_slug    TEXT    NOT NULL CHECK (plan_slug IN ('plus')),
        interval     TEXT    NOT NULL CHECK (interval IN ('month', 'year')),
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 100000000),
        currency     TEXT    NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
        valid_from   TEXT    NOT NULL,
        valid_until  TEXT,
        created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        CHECK (valid_until IS NULL OR valid_until > valid_from)
      );
      CREATE UNIQUE INDEX idx_prices_current ON prices(plan_slug, interval) WHERE valid_until IS NULL;

      -- Nenhum dado de cartão existe aqui: só referências opacas do provedor de pagamento.
      CREATE TABLE subscriptions (
        id                    INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id               INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        plan_slug             TEXT    NOT NULL CHECK (plan_slug IN ('plus')),
        price_id              INTEGER NOT NULL REFERENCES prices(id),
        status                TEXT    NOT NULL CHECK (status IN ('pending', 'active', 'past_due', 'canceled', 'expired')),
        provider              TEXT    NOT NULL,
        checkout_ref          TEXT    NOT NULL,
        provider_sub_ref      TEXT,
        current_period_end    TEXT,
        cancel_at_period_end  INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
        created_at            TEXT    NOT NULL,
        updated_at            TEXT    NOT NULL,
        UNIQUE (provider, checkout_ref)
      );
      CREATE UNIQUE INDEX idx_sub_provider_ref ON subscriptions(provider, provider_sub_ref) WHERE provider_sub_ref IS NOT NULL;
      CREATE INDEX idx_sub_user ON subscriptions(user_id, status);
      -- No máximo uma assinatura aberta (pendente/ativa/em atraso) por pessoa.
      CREATE UNIQUE INDEX idx_sub_one_open ON subscriptions(user_id) WHERE status IN ('pending', 'active', 'past_due');

      -- Cada evento de webhook é processado UMA vez (reenvio do provedor = no-op).
      CREATE TABLE billing_events (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        provider    TEXT NOT NULL,
        event_id    TEXT NOT NULL,
        type        TEXT NOT NULL,
        outcome     TEXT NOT NULL,
        received_at TEXT NOT NULL,
        UNIQUE (provider, event_id)
      );

      -- Uso de cota por pessoa, recurso e período (dia local). Incremento atômico em SQL.
      CREATE TABLE quota_usage (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        feature TEXT    NOT NULL,
        period  TEXT    NOT NULL,
        used    INTEGER NOT NULL CHECK (used >= 0),
        PRIMARY KEY (user_id, feature, period)
      );
    `,
  },
  {
    id: '0014_ai_pipeline',
    sql: `
      -- Fontes legais: uma norma consultada em uma versão consolidada. Vigência e data do texto são DECLARADAS por
      -- uma pessoa e confirmadas por outra; a plataforma nunca presume que uma lei continua em vigor.
      ALTER TABLE content_references ADD COLUMN legal_key TEXT;
      ALTER TABLE content_references ADD COLUMN legal_status TEXT CHECK (legal_status IN ('in_force', 'repealed', 'superseded'));
      ALTER TABLE content_references ADD COLUMN consolidated_at TEXT;
      ALTER TABLE content_references ADD COLUMN superseded_by INTEGER REFERENCES content_references(id);
      ALTER TABLE content_references ADD COLUMN edited_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

      -- Cada chamada ao modelo de IA fica registrada (quem pediu, qual modelo, quanto custou em tokens, o que voltou).
      CREATE TABLE ai_jobs (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        kind           TEXT    NOT NULL CHECK (kind IN ('question_drafts')),
        requested_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        lesson_id      INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
        params         TEXT    NOT NULL CHECK (json_valid(params)),
        provider       TEXT    NOT NULL,
        model          TEXT    NOT NULL,
        sandbox        INTEGER NOT NULL CHECK (sandbox IN (0, 1)),
        prompt_version TEXT    NOT NULL,
        status         TEXT    NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
        created_count  INTEGER NOT NULL DEFAULT 0,
        rejected_count INTEGER NOT NULL DEFAULT 0,
        input_tokens   INTEGER,
        output_tokens  INTEGER,
        error          TEXT,
        raw_output     TEXT,
        created_at     TEXT    NOT NULL,
        finished_at    TEXT
      );
      CREATE INDEX idx_ai_jobs_user ON ai_jobs(requested_by, created_at);

      -- Rascunhos vindos de IA são marcados; a marca segue para a questão publicada (transparência).
      ALTER TABLE cms_revisions ADD COLUMN ai_job_id INTEGER REFERENCES ai_jobs(id);
      ALTER TABLE questions ADD COLUMN ai_assisted INTEGER NOT NULL DEFAULT 0 CHECK (ai_assisted IN (0, 1));
    `,
  },
  {
    id: '0015_source_documents',
    sql: `
      -- Material enviado pela equipe (motor de conteúdo). Guarda o ORIGINAL (proveniência e reprocessamento)
      -- e a árvore normalizada extraída dele. Nada daqui chega ao estudante: só vira conteúdo por rascunho + revisão.
      CREATE TABLE source_documents (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        title             TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
        subject_id        INTEGER NOT NULL REFERENCES subjects(id),
        filename          TEXT    NOT NULL,
        format            TEXT    NOT NULL CHECK (format IN ('md', 'txt', 'docx')),
        size              INTEGER NOT NULL CHECK (size > 0),
        sha256            TEXT    NOT NULL UNIQUE,
        data              BLOB    NOT NULL,
        -- Direitos DECLARADOS por quem enviou; a plataforma não presume que pode usar o material.
        rights            TEXT    NOT NULL CHECK (rights IN ('own', 'licensed', 'public_domain', 'authorized')),
        rights_note       TEXT    NOT NULL DEFAULT '',
        extractor_version TEXT    NOT NULL,
        tree              TEXT    NOT NULL CHECK (json_valid(tree)),
        stats             TEXT    NOT NULL CHECK (json_valid(stats)),
        warnings          TEXT    NOT NULL CHECK (json_valid(warnings)),
        created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at        TEXT    NOT NULL,
        CHECK (rights = 'own' OR length(rights_note) > 0)
      );
      CREATE INDEX idx_source_documents_subject ON source_documents(subject_id, created_at);
    `,
  },
  {
    id: '0016_account_deletion',
    sql: `
      -- Exclusão de conta: a assinatura (registro financeiro) sobrevive SEM vínculo com a pessoa.
      -- SQLite não altera FK/NOT NULL no lugar: recria a tabela (nenhuma outra tabela aponta para ela).
      CREATE TABLE subscriptions_new (
        id                    INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id               INTEGER REFERENCES users(id) ON DELETE SET NULL,
        plan_slug             TEXT    NOT NULL CHECK (plan_slug IN ('plus')),
        price_id              INTEGER NOT NULL REFERENCES prices(id),
        status                TEXT    NOT NULL CHECK (status IN ('pending', 'active', 'past_due', 'canceled', 'expired')),
        provider              TEXT    NOT NULL,
        checkout_ref          TEXT    NOT NULL,
        provider_sub_ref      TEXT,
        current_period_end    TEXT,
        cancel_at_period_end  INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
        created_at            TEXT    NOT NULL,
        updated_at            TEXT    NOT NULL,
        UNIQUE (provider, checkout_ref)
      );
      INSERT INTO subscriptions_new SELECT id, user_id, plan_slug, price_id, status, provider, checkout_ref, provider_sub_ref, current_period_end, cancel_at_period_end, created_at, updated_at FROM subscriptions;
      DROP TABLE subscriptions;
      ALTER TABLE subscriptions_new RENAME TO subscriptions;
      CREATE UNIQUE INDEX idx_sub_provider_ref ON subscriptions(provider, provider_sub_ref) WHERE provider_sub_ref IS NOT NULL;
      CREATE INDEX idx_sub_user ON subscriptions(user_id, status);
      CREATE UNIQUE INDEX idx_sub_one_open ON subscriptions(user_id) WHERE status IN ('pending', 'active', 'past_due');

      -- Sem nome nem e-mail: só o bastante para reaplicar a exclusão ao restaurar um backup antigo.
      CREATE TABLE account_deletions (
        user_id         INTEGER NOT NULL,
        user_created_at TEXT    NOT NULL,
        deleted_at      TEXT    NOT NULL,
        PRIMARY KEY (user_id, user_created_at)
      );
    `,
  },
  {
    id: '0017_question_reports',
    sql: `
      -- Avisos de estudantes sobre questões. A equipe nunca vê quem avisou; some junto com a conta.
      CREATE TABLE question_reports (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id INTEGER NOT NULL REFERENCES questions(id),
        reason      TEXT    NOT NULL CHECK (reason IN ('wrong_answer', 'unclear', 'typo', 'other')),
        note        TEXT    NOT NULL DEFAULT '' CHECK (length(note) <= 500),
        created_at  TEXT    NOT NULL,
        resolved_at TEXT,
        resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE UNIQUE INDEX idx_reports_one_open ON question_reports(user_id, question_id) WHERE resolved_at IS NULL;
      CREATE INDEX idx_reports_open ON question_reports(question_id) WHERE resolved_at IS NULL;
    `,
  },
  {
    id: '0018_question_media',
    sql: `
      -- Uma imagem por questão (gráfico, mapa, tirinha). O lugar dela no texto é a linha "[imagem]" (ou o fim).
      ALTER TABLE questions ADD COLUMN media_id INTEGER REFERENCES media(id);
      CREATE INDEX idx_questions_media ON questions(media_id) WHERE media_id IS NOT NULL;
      -- As revisões guardam o formato completo: o campo novo entra em todas, para o instantâneo continuar comparável.
      UPDATE cms_revisions SET data = json_set(data, '$.mediaId', NULL) WHERE entity_type = 'question' AND json_type(data, '$.mediaId') IS NULL;
    `,
  },
  {
    id: '0019_exam_attempts',
    sql: `
      CREATE TABLE exam_attempts (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        exam_id       INTEGER NOT NULL REFERENCES exams(id),
        started_at    TEXT    NOT NULL,
        deadline_at   TEXT    NOT NULL,
        finished_at   TEXT,
        finish_reason TEXT    CHECK (finish_reason IN ('submitted', 'timeout')),
        correct_count INTEGER,
        total         INTEGER,
        xp            INTEGER NOT NULL DEFAULT 0,
        CHECK ((finished_at IS NULL) = (finish_reason IS NULL))
      );
      CREATE UNIQUE INDEX idx_exam_attempts_one_open ON exam_attempts(user_id, exam_id) WHERE finished_at IS NULL;
      -- Uma linha por questão desde o início: a prova fica congelada mesmo que o simulado seja editado.
      CREATE TABLE exam_answers (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_id        INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
        position          INTEGER NOT NULL,
        question_id       INTEGER NOT NULL REFERENCES questions(id),
        selected_position INTEGER,
        flagged           INTEGER NOT NULL DEFAULT 0 CHECK (flagged IN (0, 1)),
        -- nulo até o fim; continua nulo se a questão foi anulada (despublicada durante a prova)
        is_correct        INTEGER CHECK (is_correct IN (0, 1)),
        answered_at       TEXT,
        UNIQUE (attempt_id, question_id)
      );

      -- answer_events passa a aceitar respostas de simulado (CHECK não pode ser alterado no lugar).
      CREATE TABLE answer_events_new (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id   INTEGER NOT NULL REFERENCES questions(id),
        topic_id      INTEGER NOT NULL REFERENCES topics(id),
        source        TEXT    NOT NULL CHECK (source IN ('lesson', 'review', 'exam')),
        source_id     INTEGER NOT NULL,
        is_correct    INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        difficulty    TEXT    NOT NULL CHECK (difficulty IN ('facil', 'medio', 'dificil')),
        confidence    TEXT    CHECK (confidence IN ('chute', 'duvida', 'certeza')),
        elapsed_ms    INTEGER CHECK (elapsed_ms BETWEEN 0 AND 3600000),
        local_date    TEXT    NOT NULL,
        answered_at   TEXT    NOT NULL,
        prev_event_at TEXT,
        UNIQUE (source, source_id)
      );
      INSERT INTO answer_events_new (id, user_id, question_id, topic_id, source, source_id, is_correct, difficulty, confidence, elapsed_ms, local_date, answered_at, prev_event_at)
        SELECT id, user_id, question_id, topic_id, source, source_id, is_correct, difficulty, confidence, elapsed_ms, local_date, answered_at, prev_event_at FROM answer_events;
      DROP TABLE answer_events;
      ALTER TABLE answer_events_new RENAME TO answer_events;
      CREATE INDEX idx_events_user_topic ON answer_events(user_id, topic_id, answered_at);
      CREATE INDEX idx_events_user_question ON answer_events(user_id, question_id, answered_at);
    `,
  },
  {
    id: '0020_option_count',
    sql: `
      -- Quantas alternativas a questão tinha QUANDO foi respondida: é o que define a chance de acertar no chute.
      -- Guardado por resposta porque a questão pode ser editada depois. Até aqui toda questão tinha 4.
      ALTER TABLE answer_events ADD COLUMN option_count INTEGER NOT NULL DEFAULT 4 CHECK (option_count BETWEEN 2 AND 5);
      ALTER TABLE srs_observations ADD COLUMN option_count INTEGER NOT NULL DEFAULT 4 CHECK (option_count BETWEEN 2 AND 5);
    `,
  },
  {
    id: '0021_areas_and_units',
    sql: `
      -- Área (Linguagens, Humanas...) agrupa matérias; unidade agrupa tópicos dentro da matéria.
      CREATE TABLE areas (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id  INTEGER NOT NULL REFERENCES goals(id),
        slug     TEXT    NOT NULL,
        name     TEXT    NOT NULL,
        position INTEGER NOT NULL,
        UNIQUE (goal_id, slug)
      );
      CREATE TABLE units (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        slug       TEXT    NOT NULL,
        name       TEXT    NOT NULL,
        -- Grupo da matriz oficial a que a unidade responde (muda quando a matriz mudar; o progresso não depende disto).
        reference  TEXT    NOT NULL DEFAULT '',
        position   INTEGER NOT NULL,
        UNIQUE (subject_id, slug)
      );
      ALTER TABLE subjects ADD COLUMN area_id INTEGER REFERENCES areas(id);
      ALTER TABLE topics ADD COLUMN unit_id INTEGER REFERENCES units(id);
      CREATE INDEX idx_topics_unit ON topics (unit_id);
      -- "Linguagens" é área, não matéria: os tópicos que já existiam são de Português. Mesmo id, progresso intacto.
      UPDATE subjects SET slug = 'portugues', name = 'Português'
       WHERE slug = 'linguagens' AND goal_id = (SELECT id FROM goals WHERE slug = 'enem');
    `,
  },
  curriculumTree,
  answerRegistry,
  contentLinks,
  contentEngine,
  engineHistory,
  contentPackages,
  interactiveLessons,
];
