/**
 * Fases B e H: árvore curricular flexível, trilhas separadas do conteúdo e registro único de respostas.
 * As tabelas antigas NÃO são apagadas: viram `legacy_*`, congeladas (só aceitam a exclusão em cascata de uma conta).
 * Plano, mapa de dados e reversão: docs/migracao-0022-0023.md.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './migrations';

const num = (db: DatabaseSync, sql: string): number => (db.prepare(sql).get() as { n: number }).n;
/** Compara duas contagens e descreve a diferença. */
const same = (db: DatabaseSync, what: string, before: string, after: string): string[] => {
  const a = num(db, before); const b = num(db, after); return a === b ? [] : [`${what}: havia ${a}, ficou ${b}`];
};
const freeze = (tables: string[]): string => tables.map((t) => ['INSERT', 'UPDATE'].map((op) =>
  `CREATE TRIGGER ${t}_no_${op.toLowerCase()} BEFORE ${op} ON ${t} BEGIN SELECT RAISE(ABORT, '${t} é histórica e não aceita gravação'); END;`).join('\n')).join('\n');

export const curriculumTree: Migration = {
  id: '0022_curriculum_tree',
  rebuild: true,
  sql: `
    ALTER TABLE areas RENAME TO legacy_areas;
    ALTER TABLE subjects RENAME TO legacy_subjects;
    ALTER TABLE units RENAME TO legacy_units;
    ALTER TABLE topics RENAME TO legacy_topics;

    -- Tipos de elemento são DADOS, não código: criar um tipo novo é inserir uma linha.
    -- role marca os dois papéis que o sistema precisa reconhecer em qualquer profundidade:
    -- 'subject' define o acesso do professor e a matéria mostrada; 'area' agrupa matérias na tela.
    CREATE TABLE node_types (
      slug     TEXT    PRIMARY KEY,
      name     TEXT    NOT NULL,
      role     TEXT    UNIQUE CHECK (role IN ('area', 'subject')),
      position INTEGER NOT NULL
    );
    INSERT INTO node_types (slug, name, role, position) VALUES
      ('area', 'Área do conhecimento', 'area', 1), ('disciplina', 'Disciplina', 'subject', 2), ('eixo', 'Eixo temático', NULL, 3),
      ('unidade', 'Unidade', NULL, 4), ('assunto', 'Assunto', NULL, 5), ('subassunto', 'Subassunto', NULL, 6), ('topico', 'Tópico', NULL, 7);

    -- O conhecimento. Não sabe de provas, objetivos nem trilhas. Profundidade livre.
    CREATE TABLE curriculum_nodes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id   INTEGER REFERENCES curriculum_nodes(id),
      node_type   TEXT    NOT NULL REFERENCES node_types(slug),
      -- Derivado: a disciplina mais próxima subindo a árvore (ela mesma, se for uma). Só curriculum/nodes.ts grava.
      subject_id  INTEGER REFERENCES curriculum_nodes(id),
      slug        TEXT    NOT NULL,
      code        TEXT    UNIQUE,
      name        TEXT    NOT NULL CHECK (length(trim(name)) > 0),
      description TEXT    NOT NULL DEFAULT '',
      reference   TEXT    NOT NULL DEFAULT '',
      position    INTEGER NOT NULL,
      status      TEXT    NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
      version     INTEGER NOT NULL DEFAULT 1,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      CHECK (parent_id IS NULL OR parent_id <> id)
    );

    -- Tópicos mantêm o MESMO id (lições, respostas e revisões do CMS apontam para ele). Os demais ganham id novo.
    CREATE TABLE legacy_curriculum_map (
      kind TEXT NOT NULL CHECK (kind IN ('area', 'subject', 'unit', 'topic')), old_id INTEGER NOT NULL, node_id INTEGER NOT NULL UNIQUE,
      PRIMARY KEY (kind, old_id)
    );
    INSERT INTO legacy_curriculum_map SELECT 'topic', id, id FROM legacy_topics;
    INSERT INTO legacy_curriculum_map
      SELECT kind, id, (SELECT MAX(COALESCE((SELECT MAX(id) FROM legacy_topics), 0), COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'legacy_topics'), 0))) + ROW_NUMBER() OVER (ORDER BY ord, id)
        FROM (SELECT 'area' kind, id, 1 ord FROM legacy_areas UNION ALL SELECT 'subject', id, 2 FROM legacy_subjects UNION ALL SELECT 'unit', id, 3 FROM legacy_units);

    -- Objetivos diferentes podiam ter matérias de mesmo identificador; na árvore única, a repetida recebe um sufixo. Nada é unido sozinho.
    INSERT INTO curriculum_nodes (id, parent_id, node_type, subject_id, slug, name, position)
      SELECT m.node_id, NULL, 'area', NULL, a.slug || CASE WHEN ROW_NUMBER() OVER (PARTITION BY a.slug ORDER BY a.id) > 1 THEN '-' || a.id ELSE '' END, a.name, a.position
        FROM legacy_areas a JOIN legacy_curriculum_map m ON m.kind = 'area' AND m.old_id = a.id;
    INSERT INTO curriculum_nodes (id, parent_id, node_type, subject_id, slug, name, position)
      SELECT m.node_id, pa.node_id, 'disciplina', m.node_id, s.slug || CASE WHEN ROW_NUMBER() OVER (PARTITION BY s.slug, pa.node_id ORDER BY s.id) > 1 THEN '-' || s.id ELSE '' END, s.name, s.position
        FROM legacy_subjects s JOIN legacy_curriculum_map m ON m.kind = 'subject' AND m.old_id = s.id LEFT JOIN legacy_curriculum_map pa ON pa.kind = 'area' AND pa.old_id = s.area_id;
    INSERT INTO curriculum_nodes (id, parent_id, node_type, subject_id, slug, name, reference, position)
      SELECT m.node_id, ps.node_id, 'unidade', ps.node_id, u.slug, u.name, u.reference, u.position
        FROM legacy_units u JOIN legacy_curriculum_map m ON m.kind = 'unit' AND m.old_id = u.id JOIN legacy_curriculum_map ps ON ps.kind = 'subject' AND ps.old_id = u.subject_id;
    INSERT INTO curriculum_nodes (id, parent_id, node_type, subject_id, slug, name, description, position)
      SELECT t.id, COALESCE(pu.node_id, ps.node_id), 'topico', ps.node_id, t.slug, t.name, t.description, t.position
        FROM legacy_topics t JOIN legacy_curriculum_map ps ON ps.kind = 'subject' AND ps.old_id = t.subject_id LEFT JOIN legacy_curriculum_map pu ON pu.kind = 'unit' AND pu.old_id = t.unit_id;

    CREATE UNIQUE INDEX idx_nodes_sibling_slug ON curriculum_nodes (COALESCE(parent_id, 0), node_type, slug);
    CREATE INDEX idx_nodes_parent ON curriculum_nodes (parent_id, position);
    CREATE INDEX idx_nodes_subject ON curriculum_nodes (subject_id);

    -- Ninguém pode ser descendente de si mesmo, nem por SQL direto.
    CREATE TRIGGER curriculum_no_cycle BEFORE UPDATE OF parent_id ON curriculum_nodes
      WHEN NEW.parent_id IS NOT NULL AND EXISTS (
        WITH RECURSIVE up(id) AS (SELECT NEW.parent_id UNION SELECT n.parent_id FROM curriculum_nodes n JOIN up ON n.id = up.id WHERE n.parent_id IS NOT NULL)
        SELECT 1 FROM up WHERE id = NEW.id)
      BEGIN SELECT RAISE(ABORT, 'curriculum_cycle'); END;

    -- Histórico: o estado completo do elemento em cada versão.
    CREATE TABLE curriculum_node_versions (
      node_id  INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      version  INTEGER NOT NULL,
      data     TEXT    NOT NULL CHECK (json_valid(data)),
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      at       TEXT    NOT NULL,
      PRIMARY KEY (node_id, version)
    );
    INSERT INTO curriculum_node_versions (node_id, version, data, at)
      SELECT id, 1, json_object('parentId', parent_id, 'nodeType', node_type, 'slug', slug, 'code', code, 'name', name, 'description', description, 'reference', reference, 'position', position, 'status', status), updated_at FROM curriculum_nodes;

    -- Ligações entre partes diferentes da árvore, sem copiar o assunto. Pedagógicas: não mudam a ordem de nenhuma trilha.
    CREATE TABLE node_relations (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      kind         TEXT    NOT NULL CHECK (kind IN ('requires', 'related')),
      from_id      INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      to_id        INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      status       TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed')),
      created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      confirmed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at   TEXT    NOT NULL,
      confirmed_at TEXT,
      UNIQUE (kind, from_id, to_id),
      CHECK (from_id <> to_id),
      CHECK (kind = 'requires' OR from_id < to_id), -- "relacionado" vale nos dois sentidos: uma linha só
      CHECK (confirmed_by IS NULL OR created_by IS NULL OR confirmed_by <> created_by)
    );
    CREATE INDEX idx_relations_to ON node_relations (to_id);
    CREATE TRIGGER relation_no_cycle BEFORE INSERT ON node_relations
      WHEN NEW.kind = 'requires' AND EXISTS (
        WITH RECURSIVE need(id) AS (SELECT NEW.to_id UNION SELECT r.to_id FROM node_relations r JOIN need ON r.from_id = need.id WHERE r.kind = 'requires')
        SELECT 1 FROM need WHERE id = NEW.from_id)
      BEGIN SELECT RAISE(ABORT, 'relation_cycle'); END;

    -- Tabelas que apontavam para as antigas: recriadas com os mesmos dados.
    CREATE TABLE lessons_new (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      -- O elemento curricular que a lição ensina.
      topic_id   INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      slug       TEXT    NOT NULL,
      title      TEXT    NOT NULL,
      summary    TEXT    NOT NULL,
      position   INTEGER NOT NULL,
      xp_reward  INTEGER NOT NULL DEFAULT 20 CHECK (xp_reward >= 0),
      status     TEXT    NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'archived')),
      version    INTEGER NOT NULL DEFAULT 1,
      cms_locked INTEGER NOT NULL DEFAULT 0 CHECK (cms_locked IN (0, 1)),
      UNIQUE (topic_id, slug)
    );
    INSERT INTO lessons_new (id, topic_id, slug, title, summary, position, xp_reward, status, version, cms_locked)
      SELECT id, topic_id, slug, title, summary, position, xp_reward, status, version, cms_locked FROM lessons;
    CREATE TEMP TABLE before_lessons AS SELECT * FROM lessons;
    DROP TABLE lessons;
    ALTER TABLE lessons_new RENAME TO lessons;

    CREATE TABLE teacher_subjects_new (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      PRIMARY KEY (user_id, subject_id)
    );
    INSERT INTO teacher_subjects_new SELECT t.user_id, m.node_id FROM teacher_subjects t JOIN legacy_curriculum_map m ON m.kind = 'subject' AND m.old_id = t.subject_id;
    CREATE TEMP TABLE before_teacher_subjects AS SELECT * FROM teacher_subjects;
    DROP TABLE teacher_subjects;
    ALTER TABLE teacher_subjects_new RENAME TO teacher_subjects;

    CREATE TABLE source_documents_new (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      title             TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
      subject_id        INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      filename          TEXT    NOT NULL,
      format            TEXT    NOT NULL CHECK (format IN ('md', 'txt', 'docx')),
      size              INTEGER NOT NULL CHECK (size > 0),
      sha256            TEXT    NOT NULL UNIQUE,
      data              BLOB    NOT NULL,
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
    INSERT INTO source_documents_new
      SELECT d.id, d.title, m.node_id, d.filename, d.format, d.size, d.sha256, d.data, d.rights, d.rights_note, d.extractor_version, d.tree, d.stats, d.warnings, d.created_by, d.created_at
        FROM source_documents d JOIN legacy_curriculum_map m ON m.kind = 'subject' AND m.old_id = d.subject_id;
    CREATE TEMP TABLE before_source_documents AS SELECT id FROM source_documents;
    DROP TABLE source_documents;
    ALTER TABLE source_documents_new RENAME TO source_documents;
    CREATE INDEX idx_source_documents_subject ON source_documents (subject_id, created_at);

    -- Conteúdo só no último nível de cada ramo, seja qual for a profundidade.
    CREATE TRIGGER lesson_only_on_leaf BEFORE INSERT ON lessons WHEN EXISTS (SELECT 1 FROM curriculum_nodes WHERE parent_id = NEW.topic_id)
      BEGIN SELECT RAISE(ABORT, 'node_has_children'); END;
    CREATE TRIGGER lesson_move_only_to_leaf BEFORE UPDATE OF topic_id ON lessons WHEN EXISTS (SELECT 1 FROM curriculum_nodes WHERE parent_id = NEW.topic_id)
      BEGIN SELECT RAISE(ABORT, 'node_has_children'); END;
    CREATE TRIGGER node_parent_without_lessons BEFORE INSERT ON curriculum_nodes WHEN EXISTS (SELECT 1 FROM lessons WHERE topic_id = NEW.parent_id)
      BEGIN SELECT RAISE(ABORT, 'parent_has_lessons'); END;
    CREATE TRIGGER node_move_parent_without_lessons BEFORE UPDATE OF parent_id ON curriculum_nodes WHEN EXISTS (SELECT 1 FROM lessons WHERE topic_id = NEW.parent_id)
      BEGIN SELECT RAISE(ABORT, 'parent_has_lessons'); END;

    -- A TRILHA: como um objetivo percorre o conhecimento. Só referências; o mesmo conteúdo serve a quantas trilhas for preciso.
    CREATE TABLE learning_paths (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id     INTEGER NOT NULL REFERENCES goals(id),
      slug        TEXT    NOT NULL,
      name        TEXT    NOT NULL,
      status      TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
      version     INTEGER NOT NULL DEFAULT 1,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (goal_id, slug)
    );
    -- O aluno segue UMA trilha por objetivo.
    CREATE UNIQUE INDEX idx_paths_one_published ON learning_paths (goal_id) WHERE status = 'published';
    CREATE TABLE path_sections (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      path_id  INTEGER NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
      node_id  INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      position INTEGER NOT NULL,
      UNIQUE (path_id, node_id)
    );
    -- Uma "estrela" da trilha.
    CREATE TABLE path_stages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      path_id    INTEGER NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
      section_id INTEGER NOT NULL REFERENCES path_sections(id) ON DELETE CASCADE,
      node_id    INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      position   INTEGER NOT NULL,
      UNIQUE (path_id, node_id)
    );
    CREATE INDEX idx_path_stages_section ON path_stages (section_id, position);
    CREATE TABLE path_stage_requirements (
      stage_id          INTEGER NOT NULL REFERENCES path_stages(id) ON DELETE CASCADE,
      requires_stage_id INTEGER NOT NULL REFERENCES path_stages(id) ON DELETE CASCADE,
      PRIMARY KEY (stage_id, requires_stage_id),
      CHECK (stage_id <> requires_stage_id)
    );
    CREATE TRIGGER path_requirement_no_cycle BEFORE INSERT ON path_stage_requirements
      WHEN EXISTS (
        WITH RECURSIVE need(id) AS (SELECT NEW.requires_stage_id UNION SELECT r.requires_stage_id FROM path_stage_requirements r JOIN need ON r.stage_id = need.id)
        SELECT 1 FROM need WHERE id = NEW.stage_id)
      BEGIN SELECT RAISE(ABORT, 'path_cycle'); END;
    CREATE TABLE path_items (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      stage_id       INTEGER NOT NULL REFERENCES path_stages(id) ON DELETE CASCADE,
      lesson_id      INTEGER NOT NULL REFERENCES lessons(id),
      position       INTEGER NOT NULL,
      -- 0 = opcional: aparece, dá XP, mas não trava a sequência nem conta para completar a estrela.
      required       INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0, 1)),
      -- Versão da lição quando entrou na trilha (referência para quem cuida dela). O aluno recebe sempre a publicada.
      lesson_version INTEGER NOT NULL,
      UNIQUE (stage_id, lesson_id)
    );
    CREATE INDEX idx_path_items_lesson ON path_items (lesson_id);
    CREATE TABLE learning_path_versions (
      path_id  INTEGER NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
      version  INTEGER NOT NULL,
      plan     TEXT    NOT NULL CHECK (json_valid(plan)),
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      at       TEXT    NOT NULL,
      PRIMARY KEY (path_id, version)
    );

    INSERT INTO learning_paths (goal_id, slug, name, status) SELECT g.id, 'principal', 'Trilha ' || g.name, 'published' FROM goals g WHERE EXISTS (SELECT 1 FROM legacy_subjects s WHERE s.goal_id = g.id) ORDER BY g.id;
    INSERT INTO path_sections (path_id, node_id, position)
      SELECT p.id, m.node_id, s.position FROM legacy_subjects s JOIN learning_paths p ON p.goal_id = s.goal_id JOIN legacy_curriculum_map m ON m.kind = 'subject' AND m.old_id = s.id ORDER BY p.id, s.position, s.id;
    INSERT INTO path_stages (path_id, section_id, node_id, position)
      SELECT x.path_id, x.id, t.id, t.position FROM legacy_topics t JOIN legacy_curriculum_map m ON m.kind = 'subject' AND m.old_id = t.subject_id JOIN path_sections x ON x.node_id = m.node_id ORDER BY x.id, t.position, t.id;
    INSERT INTO path_stage_requirements (stage_id, requires_stage_id)
      SELECT a.id, b.id FROM legacy_topics t JOIN path_stages a ON a.node_id = t.id JOIN path_stages b ON b.node_id = t.prerequisite_topic_id AND b.path_id = a.path_id;
    INSERT INTO path_items (stage_id, lesson_id, position, lesson_version) SELECT s.id, l.id, l.position, l.version FROM lessons l JOIN path_stages s ON s.node_id = l.topic_id ORDER BY s.id, l.position, l.id;

    -- Leituras prontas, em cima da árvore (sem dados próprios).
    CREATE VIEW subjects AS SELECT n.id, n.parent_id, n.slug, n.name, n.position, n.status FROM curriculum_nodes n JOIN node_types k ON k.slug = n.node_type WHERE k.role = 'subject';
    -- Tópico = o último nível de cada ramo de uma disciplina, em qualquer profundidade.
    CREATE VIEW topics AS SELECT n.id, n.subject_id, n.parent_id, n.slug, n.name, n.description, n.position, n.status FROM curriculum_nodes n
      WHERE n.subject_id IS NOT NULL AND n.subject_id <> n.id AND NOT EXISTS (SELECT 1 FROM curriculum_nodes c WHERE c.parent_id = n.id);
    CREATE VIEW goal_lessons AS SELECT DISTINCT p.goal_id, i.lesson_id FROM learning_paths p JOIN path_stages s ON s.path_id = p.id JOIN path_items i ON i.stage_id = s.id WHERE p.status = 'published';

    ${freeze(['legacy_areas', 'legacy_subjects', 'legacy_units', 'legacy_topics', 'legacy_curriculum_map'])}
  `,
  verify: (db) => {
    const out = [
      ...same(db, 'elementos da árvore', 'SELECT (SELECT COUNT(*) FROM legacy_areas) + (SELECT COUNT(*) FROM legacy_subjects) + (SELECT COUNT(*) FROM legacy_units) + (SELECT COUNT(*) FROM legacy_topics) n', 'SELECT COUNT(*) n FROM curriculum_nodes'),
      ...same(db, 'lições iguais', 'SELECT COUNT(*) n FROM before_lessons', 'SELECT COUNT(*) n FROM (SELECT id, topic_id, slug, title, summary, position, xp_reward, status, version, cms_locked FROM before_lessons INTERSECT SELECT id, topic_id, slug, title, summary, position, xp_reward, status, version, cms_locked FROM lessons)'),
      ...same(db, 'disciplinas de professores', 'SELECT COUNT(*) n FROM before_teacher_subjects', 'SELECT COUNT(*) n FROM teacher_subjects'),
      ...same(db, 'materiais enviados', 'SELECT COUNT(*) n FROM before_source_documents', 'SELECT COUNT(*) n FROM source_documents'),
      ...same(db, 'matérias nas trilhas', 'SELECT COUNT(*) n FROM legacy_subjects', 'SELECT COUNT(*) n FROM path_sections'),
      ...same(db, 'tópicos nas trilhas', 'SELECT COUNT(*) n FROM legacy_topics', 'SELECT COUNT(*) n FROM path_stages'),
      ...same(db, 'pré-requisitos', 'SELECT COUNT(*) n FROM legacy_topics WHERE prerequisite_topic_id IS NOT NULL', 'SELECT COUNT(*) n FROM path_stage_requirements'),
      ...same(db, 'lições nas trilhas', 'SELECT COUNT(*) n FROM lessons', 'SELECT COUNT(*) n FROM path_items'),
      ...same(db, 'tópico na disciplina de origem', 'SELECT COUNT(*) n FROM legacy_topics', "SELECT COUNT(*) n FROM legacy_topics t JOIN curriculum_nodes n ON n.id = t.id JOIN legacy_curriculum_map m ON m.kind = 'subject' AND m.old_id = t.subject_id AND m.node_id = n.subject_id"),
    ];
    db.exec('DROP TABLE before_lessons; DROP TABLE before_teacher_subjects; DROP TABLE before_source_documents;');
    return out;
  },
};

const HISTORY = ['legacy_lesson_attempts', 'legacy_attempt_answers', 'legacy_review_answers', 'legacy_exam_attempts', 'legacy_exam_answers', 'legacy_answer_events'];

export const answerRegistry: Migration = {
  id: '0023_answer_registry',
  sql: `
    ALTER TABLE lesson_attempts RENAME TO legacy_lesson_attempts;
    ALTER TABLE attempt_answers RENAME TO legacy_attempt_answers;
    ALTER TABLE review_answers RENAME TO legacy_review_answers;
    ALTER TABLE exam_attempts RENAME TO legacy_exam_attempts;
    ALTER TABLE exam_answers RENAME TO legacy_exam_answers;
    ALTER TABLE answer_events RENAME TO legacy_answer_events;

    -- De onde vem a tentativa e em que formato é a resposta: DADOS, para uma modalidade nova não exigir recriar tabelas.
    CREATE TABLE attempt_kinds (slug TEXT PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO attempt_kinds VALUES ('lesson', 'Lição'), ('review', 'Revisão do dia'), ('exam', 'Simulado');
    CREATE TABLE answer_formats (slug TEXT PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO answer_formats VALUES ('multiple_choice', 'Múltipla escolha'), ('true_false', 'Verdadeiro ou falso'), ('numeric', 'Resposta numérica'), ('fill_blanks', 'Lacunas'),
      ('matching', 'Associação'), ('ordering', 'Ordenação'), ('open_text', 'Discursiva'), ('flashcard', 'Flashcard');

    -- Uma tentativa: a pessoa fazendo uma lição, a revisão de um dia ou um simulado.
    CREATE TABLE attempts (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind           TEXT    NOT NULL REFERENCES attempt_kinds(slug),
      lesson_id      INTEGER REFERENCES lessons(id),
      -- Versão publicada quando a tentativa começou. Nula no histórico anterior a esta migração, quando não era gravada e não dá para saber.
      lesson_version INTEGER,
      exam_id        INTEGER REFERENCES exams(id),
      exam_version   INTEGER,
      -- Trilha por onde a pessoa chegou (nula: revisão, simulado e histórico antigo).
      path_id        INTEGER REFERENCES learning_paths(id) ON DELETE SET NULL,
      local_date     TEXT,
      started_at     TEXT    NOT NULL,
      deadline_at    TEXT,
      finished_at    TEXT,
      finish_reason  TEXT    CHECK (finish_reason IN ('submitted', 'timeout')),
      correct_count  INTEGER,
      total          INTEGER,
      passed         INTEGER CHECK (passed IN (0, 1)),
      xp_answers     INTEGER NOT NULL DEFAULT 0,
      xp_bonus       INTEGER NOT NULL DEFAULT 0,
      CHECK (kind <> 'lesson' OR lesson_id IS NOT NULL),
      CHECK (kind <> 'exam' OR (exam_id IS NOT NULL AND deadline_at IS NOT NULL AND (finished_at IS NULL) = (finish_reason IS NULL))),
      CHECK (kind <> 'review' OR local_date IS NOT NULL)
    );
    CREATE INDEX idx_attempts_lesson ON attempts (user_id, lesson_id) WHERE lesson_id IS NOT NULL;
    CREATE INDEX idx_attempts_exam ON attempts (user_id, exam_id) WHERE exam_id IS NOT NULL;
    -- Começar de novo o que está aberto devolve a mesma tentativa.
    CREATE UNIQUE INDEX idx_attempt_open_lesson ON attempts (user_id, lesson_id) WHERE kind = 'lesson' AND finished_at IS NULL;
    CREATE UNIQUE INDEX idx_attempt_open_exam ON attempts (user_id, exam_id) WHERE kind = 'exam' AND finished_at IS NULL;
    CREATE UNIQUE INDEX idx_attempt_review_day ON attempts (user_id, local_date) WHERE kind = 'review';

    -- TODA resposta, de qualquer atividade. Colunas comuns + response (JSON validado por formato em answers/formats.ts).
    CREATE TABLE answers (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id       INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      question_id      INTEGER NOT NULL REFERENCES questions(id),
      question_version INTEGER, -- nula só no histórico antigo de questões editadas depois
      node_id          INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      position         INTEGER NOT NULL DEFAULT 0,
      format           TEXT    NOT NULL REFERENCES answer_formats(slug),
      response         TEXT    CHECK (json_valid(response)), -- nula = em branco
      -- nulo = ainda não corrigida (prova em andamento, discursiva aguardando) ou anulada
      is_correct       INTEGER CHECK (is_correct IN (0, 1)),
      score            REAL    CHECK (score BETWEEN 0 AND 1),
      -- Comentário dado a ESTA resposta. A explicação da questão não é copiada: está na versão respondida.
      feedback         TEXT,
      difficulty       TEXT    NOT NULL CHECK (difficulty IN ('facil', 'medio', 'dificil')),
      option_count     INTEGER CHECK (option_count BETWEEN 2 AND 5),
      confidence       TEXT    CHECK (confidence IN ('chute', 'duvida', 'certeza')),
      elapsed_ms       INTEGER CHECK (elapsed_ms BETWEEN 0 AND 3600000),
      flagged          INTEGER NOT NULL DEFAULT 0 CHECK (flagged IN (0, 1)),
      xp_earned        INTEGER NOT NULL DEFAULT 0,
      answered_at      TEXT, -- quando a pessoa respondeu
      recorded_at      TEXT, -- quando passou a valer (na prova, a entrega). Nula = ainda pode mudar
      local_date       TEXT,
      previous_at      TEXT,
      CHECK (recorded_at IS NULL OR (response IS NOT NULL AND local_date IS NOT NULL)),
      CHECK ((is_correct IS NULL) = (score IS NULL))
    );
    -- Reenvio da mesma resposta (rede instável, toque duplo) nunca vira um segundo registro.
    CREATE UNIQUE INDEX idx_answers_once ON answers (attempt_id, question_id);
    CREATE INDEX idx_answers_user_node ON answers (user_id, node_id, recorded_at);
    CREATE INDEX idx_answers_user_question ON answers (user_id, question_id, recorded_at);
    CREATE INDEX idx_answers_question ON answers (question_id);

    -- Só na revisão: o que ela fez com o calendário.
    CREATE TABLE answer_reviews (
      answer_id        INTEGER PRIMARY KEY REFERENCES answers(id) ON DELETE CASCADE,
      stability_before REAL    NOT NULL,
      stability_after  REAL    NOT NULL,
      interval_after   INTEGER NOT NULL,
      due_date_after   TEXT    NOT NULL
    );

    -- Lições mantêm o id da tentativa; simulados e revisões ganham ids depois do último.
    INSERT INTO attempts (id, user_id, kind, lesson_id, lesson_version, started_at, finished_at, correct_count, total, passed, xp_answers, xp_bonus)
      SELECT a.id, a.user_id, 'lesson', a.lesson_id, CASE WHEN l.version = 1 THEN 1 END, a.started_at, a.finished_at, a.correct_count, a.total, a.passed, a.xp_answers, a.xp_bonus FROM legacy_lesson_attempts a JOIN lessons l ON l.id = a.lesson_id;
    CREATE TEMP TABLE map_exam AS SELECT id AS old_id, id + (SELECT COALESCE(MAX(id), 0) FROM legacy_lesson_attempts) AS new_id FROM legacy_exam_attempts;
    INSERT INTO attempts (id, user_id, kind, exam_id, exam_version, started_at, deadline_at, finished_at, finish_reason, correct_count, total, xp_answers)
      SELECT m.new_id, a.user_id, 'exam', a.exam_id, CASE WHEN e.version = 1 THEN 1 END, a.started_at, a.deadline_at, a.finished_at, a.finish_reason, a.correct_count, a.total, a.xp FROM legacy_exam_attempts a JOIN map_exam m ON m.old_id = a.id JOIN exams e ON e.id = a.exam_id;
    INSERT INTO attempts (user_id, kind, local_date, started_at) SELECT user_id, 'review', local_date, MIN(answered_at) FROM legacy_review_answers GROUP BY user_id, local_date ORDER BY MIN(answered_at), user_id;

    -- Cada resposta fica com o id do seu evento: a ordem do histórico não muda.
    INSERT INTO answers (id, attempt_id, user_id, question_id, question_version, node_id, format, response, is_correct, score, difficulty, option_count, confidence, elapsed_ms, xp_earned, answered_at, recorded_at, local_date, previous_at)
      SELECT e.id, a.attempt_id, e.user_id, e.question_id, CASE WHEN q.version = 1 THEN 1 END, e.topic_id, 'multiple_choice', json_object('position', a.selected_position), a.is_correct, a.is_correct, e.difficulty, e.option_count, e.confidence, e.elapsed_ms, a.xp_earned, a.answered_at, e.answered_at, e.local_date, e.prev_event_at
        FROM legacy_answer_events e JOIN legacy_attempt_answers a ON a.id = e.source_id AND e.source = 'lesson' JOIN questions q ON q.id = e.question_id;
    INSERT INTO answers (id, attempt_id, user_id, question_id, question_version, node_id, format, response, is_correct, score, difficulty, option_count, confidence, elapsed_ms, xp_earned, answered_at, recorded_at, local_date, previous_at)
      SELECT e.id, t.id, e.user_id, e.question_id, CASE WHEN q.version = 1 THEN 1 END, e.topic_id, 'multiple_choice', json_object('position', r.selected_position), r.is_correct, r.is_correct, e.difficulty, e.option_count, e.confidence, e.elapsed_ms, r.xp_earned, r.answered_at, e.answered_at, e.local_date, e.prev_event_at
        FROM legacy_answer_events e JOIN legacy_review_answers r ON r.id = e.source_id AND e.source = 'review' JOIN attempts t ON t.kind = 'review' AND t.user_id = r.user_id AND t.local_date = r.local_date JOIN questions q ON q.id = e.question_id;
    INSERT INTO answer_reviews SELECT e.id, r.stability_before, r.stability_after, r.interval_after, r.due_date_after FROM legacy_answer_events e JOIN legacy_review_answers r ON r.id = e.source_id AND e.source = 'review';
    INSERT INTO answers (id, attempt_id, user_id, question_id, question_version, node_id, position, format, response, is_correct, score, difficulty, option_count, flagged, answered_at, recorded_at, local_date, previous_at)
      SELECT e.id, m.new_id, e.user_id, e.question_id, CASE WHEN q.version = 1 THEN 1 END, e.topic_id, x.position, 'multiple_choice', json_object('position', x.selected_position), x.is_correct, x.is_correct, e.difficulty, e.option_count, x.flagged, x.answered_at, e.answered_at, e.local_date, e.prev_event_at
        FROM legacy_answer_events e JOIN legacy_exam_answers x ON x.id = e.source_id AND e.source = 'exam' JOIN map_exam m ON m.old_id = x.attempt_id JOIN questions q ON q.id = e.question_id;
    -- Questões de prova sem evento: em branco, anuladas ou de prova ainda aberta.
    INSERT INTO answers (attempt_id, user_id, question_id, question_version, node_id, position, format, response, is_correct, score, difficulty, option_count, flagged, answered_at)
      SELECT m.new_id, a.user_id, x.question_id, CASE WHEN q.version = 1 THEN 1 END, l.topic_id, x.position, 'multiple_choice', CASE WHEN x.selected_position IS NOT NULL THEN json_object('position', x.selected_position) END, x.is_correct, x.is_correct, q.difficulty,
             (SELECT COUNT(*) FROM question_options o WHERE o.question_id = q.id), x.flagged, x.answered_at
        FROM legacy_exam_answers x JOIN legacy_exam_attempts a ON a.id = x.attempt_id JOIN map_exam m ON m.old_id = a.id JOIN questions q ON q.id = x.question_id JOIN lessons l ON l.id = q.lesson_id
       WHERE NOT EXISTS (SELECT 1 FROM legacy_answer_events e WHERE e.source = 'exam' AND e.source_id = x.id) ORDER BY x.id;

    -- O XP de revisão guarda o número da resposta que o gerou: passa a ser o número novo. (Números novos começam depois do último evento,
    -- então uma resposta futura nunca cai num número já premiado.)
    -- Dois passos (negativo primeiro) para não esbarrar em si mesmo no meio do caminho.
    CREATE TEMP TABLE before_xp AS SELECT id, amount FROM xp_events;
    UPDATE xp_events SET ref_id = -(SELECT e.id FROM legacy_answer_events e WHERE e.source = 'review' AND e.source_id = xp_events.ref_id)
     WHERE kind = 'review_correct' AND EXISTS (SELECT 1 FROM legacy_answer_events e WHERE e.source = 'review' AND e.source_id = xp_events.ref_id);
    UPDATE xp_events SET ref_id = -ref_id WHERE kind = 'review_correct' AND ref_id < 0;

    -- O que foi respondido e corrigido não se reescreve. (Apagar só acontece em cascata, na exclusão da conta.)
    CREATE TRIGGER answers_are_final BEFORE UPDATE OF attempt_id, user_id, question_id, question_version, node_id, format, response, is_correct, score, difficulty, option_count, answered_at, recorded_at, local_date ON answers
      WHEN OLD.is_correct IS NOT NULL BEGIN SELECT RAISE(ABORT, 'answer_is_final'); END;

    -- Evidência de aprendizagem: respostas que valem e já foram corrigidas. É o que o motor pedagógico e os relatórios leem.
    CREATE VIEW answer_events AS
      SELECT a.id, a.user_id, a.question_id, a.question_version, a.node_id AS topic_id, t.kind AS source, a.attempt_id, a.format, a.is_correct, a.difficulty, a.option_count, a.confidence, a.elapsed_ms, a.local_date, a.recorded_at AS answered_at, a.previous_at AS prev_event_at
        FROM answers a JOIN attempts t ON t.id = a.attempt_id WHERE a.recorded_at IS NOT NULL AND a.is_correct IS NOT NULL;

    ${freeze(HISTORY)}
  `,
  verify: (db) => {
    const out = [
      ...same(db, 'tentativas de lição', 'SELECT COUNT(*) n FROM legacy_lesson_attempts', "SELECT COUNT(*) n FROM attempts WHERE kind = 'lesson'"),
      ...same(db, 'tentativas de simulado', 'SELECT COUNT(*) n FROM legacy_exam_attempts', "SELECT COUNT(*) n FROM attempts WHERE kind = 'exam'"),
      ...same(db, 'respostas em lições', 'SELECT COUNT(*) n FROM legacy_attempt_answers', "SELECT COUNT(*) n FROM answers a JOIN attempts t ON t.id = a.attempt_id WHERE t.kind = 'lesson'"),
      ...same(db, 'respostas em revisões', 'SELECT COUNT(*) n FROM legacy_review_answers', 'SELECT COUNT(*) n FROM answer_reviews'),
      ...same(db, 'questões de simulado', 'SELECT COUNT(*) n FROM legacy_exam_answers', "SELECT COUNT(*) n FROM answers a JOIN attempts t ON t.id = a.attempt_id WHERE t.kind = 'exam'"),
      ...same(db, 'evidências iguais', 'SELECT COUNT(*) n FROM legacy_answer_events', 'SELECT COUNT(*) n FROM (SELECT id, user_id, question_id, topic_id, source, is_correct, difficulty, option_count, confidence, elapsed_ms, local_date, answered_at, prev_event_at FROM legacy_answer_events INTERSECT SELECT id, user_id, question_id, topic_id, source, is_correct, difficulty, option_count, confidence, elapsed_ms, local_date, answered_at, prev_event_at FROM answer_events)'),
      ...same(db, 'evidências a mais', 'SELECT COUNT(*) n FROM legacy_answer_events', 'SELECT COUNT(*) n FROM answer_events'),
      ...same(db, 'XP total', 'SELECT COALESCE(SUM(amount), 0) n FROM before_xp', 'SELECT COALESCE(SUM(amount), 0) n FROM xp_events'),
    ];
    db.exec('DROP TABLE before_xp; DROP TABLE map_exam;');
    return out;
  },
};

export const contentLinks: Migration = {
  id: '0024_content_links',
  sql: `
    -- Dados extras do elemento, simples (chave → texto, número ou sim/não). Relações continuam em tabelas próprias.
    ALTER TABLE curriculum_nodes ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata) AND json_type(metadata) = 'object');
    ALTER TABLE learning_paths ADD COLUMN description TEXT NOT NULL DEFAULT '';
    ALTER TABLE path_items ADD COLUMN created_at TEXT; -- nula = já estava na trilha antes desta coluna

    -- Um conteúdo pode tratar de vários assuntos. O PRINCIPAL continua em lessons.topic_id: só ele recebe o domínio, para uma resposta não contar duas vezes.
    CREATE TABLE lesson_nodes (
      lesson_id  INTEGER NOT NULL REFERENCES lessons(id),
      node_id    INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT    NOT NULL,
      PRIMARY KEY (lesson_id, node_id)
    );
    CREATE INDEX idx_lesson_nodes_node ON lesson_nodes (node_id);
    CREATE TABLE question_nodes (
      question_id INTEGER NOT NULL REFERENCES questions(id),
      node_id     INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at  TEXT    NOT NULL,
      PRIMARY KEY (question_id, node_id)
    );
    CREATE INDEX idx_question_nodes_node ON question_nodes (node_id);
  `,
};
