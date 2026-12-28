/** Pacotes educacionais (.studium): identidade, versões recebidas e a ligação de cada conteúdo do pacote com o CMS. Só acrescenta tabelas. */
import type { Migration } from './migrations';

export const contentPackages: Migration = {
  id: '0027_content_packages',
  sql: `
    CREATE TABLE content_packages (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      package_id  TEXT    NOT NULL UNIQUE,
      name        TEXT    NOT NULL,
      created_at  TEXT    NOT NULL,
      updated_at  TEXT    NOT NULL
    );
    -- Cada arquivo enviado, inteiro, com o que se leu dele. Nada que não foi importado se perde.
    CREATE TABLE package_imports (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      package_ref     INTEGER REFERENCES content_packages(id),      -- nulo: o manifesto não pôde ser lido
      package_version TEXT,
      filename        TEXT    NOT NULL,
      size            INTEGER NOT NULL CHECK (size > 0),
      sha256          TEXT    NOT NULL UNIQUE,
      data            BLOB    NOT NULL,
      checked         TEXT    NOT NULL CHECK (json_valid(checked)), -- manifesto, itens e problemas
      status          TEXT    NOT NULL CHECK (status IN ('invalid', 'review', 'imported', 'rejected')),
      external_ai     INTEGER NOT NULL DEFAULT 1 CHECK (external_ai IN (0, 1)),
      created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at      TEXT    NOT NULL,
      decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
      decided_at      TEXT
    );
    CREATE INDEX idx_package_imports_package ON package_imports (package_ref, id);
    CREATE TRIGGER package_imports_final BEFORE UPDATE OF data, sha256, checked, package_ref, package_version ON package_imports BEGIN SELECT RAISE(ABORT, 'o pacote recebido não muda'); END;
    CREATE TRIGGER package_imports_keep BEFORE DELETE ON package_imports BEGIN SELECT RAISE(ABORT, 'o pacote recebido não é apagado'); END;

    -- Identidade: (pacote, content_id) → conteúdo do CMS. É o que impede duplicar ao receber uma versão nova.
    CREATE TABLE package_items (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      package_ref     INTEGER NOT NULL REFERENCES content_packages(id),
      content_id      TEXT    NOT NULL,
      entity_type     TEXT    NOT NULL CHECK (entity_type IN ('lesson', 'question')),
      entity_id       INTEGER,                                      -- preenchido quando o conteúdo é publicado
      revision_id     INTEGER REFERENCES cms_revisions(id),         -- rascunho criado pela última importação
      import_id       INTEGER NOT NULL REFERENCES package_imports(id),
      content_version TEXT    NOT NULL,
      hash            TEXT    NOT NULL,
      data            TEXT    NOT NULL CHECK (json_valid(data)),    -- o que o pacote pôs no CMS: comparado com o conteúdo vivo para achar edições feitas aqui
      lesson_content_id TEXT,                                       -- questão: a aula dela no pacote
      UNIQUE (package_ref, content_id)
    );
    CREATE INDEX idx_package_items_revision ON package_items (revision_id);
    CREATE INDEX idx_package_items_entity ON package_items (entity_type, entity_id);

    -- O que cada importação fez com cada item.
    CREATE TABLE package_import_items (
      import_id       INTEGER NOT NULL REFERENCES package_imports(id),
      content_id      TEXT    NOT NULL,
      action          TEXT    NOT NULL CHECK (action IN ('created', 'updated', 'draft_replaced', 'skipped')),
      state           TEXT    NOT NULL,
      content_version TEXT    NOT NULL,
      hash            TEXT    NOT NULL,
      revision_id     INTEGER REFERENCES cms_revisions(id),
      PRIMARY KEY (import_id, content_id)
    );
    -- Assunto do pacote → assunto do STUDIUM, escolhido por uma pessoa. Vale para as próximas versões do mesmo pacote.
    CREATE TABLE package_topic_map (
      package_ref INTEGER NOT NULL REFERENCES content_packages(id),
      ref         TEXT    NOT NULL,
      topic_id    INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      PRIMARY KEY (package_ref, ref)
    );
    -- Conteúdo que chegou de fora e foi (ou pode ter sido) escrito por IA: exige a mesma confirmação de leitura dos rascunhos de IA.
    ALTER TABLE cms_revisions ADD COLUMN external_ai INTEGER NOT NULL DEFAULT 0 CHECK (external_ai IN (0, 1));
  `,
};
