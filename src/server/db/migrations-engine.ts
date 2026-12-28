/** Motor de reconhecimento de materiais: documento → blocos → elementos → classificação → rascunho. Sem IA. */
import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './migrations';

export const contentEngine: Migration = {
  id: '0025_content_engine',
  rebuild: true,
  sql: `
    CREATE TEMP TABLE before_sources AS SELECT id, sha256, length(data) len, tree FROM source_documents;
    CREATE TABLE source_documents_new (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      title             TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
      subject_id        INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      filename          TEXT    NOT NULL,
      format            TEXT    NOT NULL CHECK (format IN ('pdf', 'docx', 'txt', 'md', 'csv', 'json')),
      size              INTEGER NOT NULL CHECK (size > 0),
      sha256            TEXT    NOT NULL UNIQUE,
      text_sha256       TEXT,              -- texto normalizado: acha o MESMO material salvo em outro arquivo ou formato
      data              BLOB    NOT NULL,  -- o original, byte a byte
      rights            TEXT    NOT NULL CHECK (rights IN ('own', 'licensed', 'public_domain', 'authorized')),
      rights_note       TEXT    NOT NULL DEFAULT '',
      origin            TEXT    NOT NULL DEFAULT '' CHECK (length(origin) <= 300),
      -- Etapas gravadas. "Aprovado" e "Publicado" são calculados dos elementos, para nunca mentirem.
      status            TEXT    NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'queued', 'processing', 'extracted', 'structured', 'classified', 'needs_review', 'rejected', 'failed')),
      error             TEXT,              -- erro TÉCNICO; pendência de conteúdo fica nos elementos
      attempts          INTEGER NOT NULL DEFAULT 0,
      version           INTEGER NOT NULL DEFAULT 0, -- quantas vezes foi reconhecido
      extractor_version TEXT    NOT NULL DEFAULT '',
      pages             INTEGER,
      doc_title         TEXT,
      warnings          TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(warnings)),
      flags             TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(flags)),
      created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at        TEXT    NOT NULL,
      updated_at        TEXT    NOT NULL,
      CHECK (rights = 'own' OR length(rights_note) > 0),
      CHECK (status <> 'failed' OR error IS NOT NULL)
    );
    -- Documentos antigos entram na fila: o original está guardado, então o motor novo relê tudo.
    INSERT INTO source_documents_new (id, title, subject_id, filename, format, size, sha256, data, rights, rights_note, status, extractor_version, warnings, created_by, created_at, updated_at)
      SELECT id, title, subject_id, filename, format, size, sha256, data, rights, rights_note, 'queued', extractor_version, warnings, created_by, created_at, created_at FROM source_documents;
    DROP TABLE source_documents;
    ALTER TABLE source_documents_new RENAME TO source_documents;
    CREATE INDEX idx_source_documents_subject ON source_documents (subject_id, created_at);
    CREATE INDEX idx_source_documents_text ON source_documents (text_sha256);

    -- O que está escrito no documento e onde. Imutável: correções humanas ficam nos elementos.
    CREATE TABLE document_blocks (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id     INTEGER NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
      sequence        INTEGER NOT NULL,
      block_type      TEXT    NOT NULL,
      raw_text        TEXT    NOT NULL,
      normalized_text TEXT    NOT NULL,
      page_number     INTEGER,
      parent_block_id INTEGER REFERENCES document_blocks(id) ON DELETE SET NULL,
      metadata        TEXT    NOT NULL CHECK (json_valid(metadata)),
      UNIQUE (document_id, sequence)
    );
    CREATE INDEX idx_document_blocks_parent ON document_blocks (parent_block_id);
    CREATE TRIGGER document_blocks_text_is_final BEFORE UPDATE OF raw_text, normalized_text, sequence, page_number ON document_blocks
      BEGIN SELECT RAISE(ABORT, 'o texto extraído não muda; corrija no elemento'); END;

    CREATE TABLE document_elements (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id   INTEGER NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
      kind          TEXT    NOT NULL CHECK (kind IN ('question', 'section')),
      first_seq     INTEGER NOT NULL,
      last_seq      INTEGER NOT NULL CHECK (last_seq >= first_seq),
      page_number   INTEGER,
      path          TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(path)),
      recognized    TEXT    NOT NULL CHECK (json_valid(recognized)),  -- o que o motor entendeu
      edited        TEXT    CHECK (edited IS NULL OR json_valid(edited)), -- o que a pessoa corrigiu; nunca é sobrescrito pelo motor
      edited_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
      flags         TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(flags)),
      status        TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'sent')),
      reason        TEXT,
      decided_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      decided_at    TEXT,
      class_status  TEXT    NOT NULL DEFAULT 'pending' CHECK (class_status IN ('suggested', 'pending', 'confirmed')),
      class_reason  TEXT    NOT NULL DEFAULT '',
      human         INTEGER NOT NULL DEFAULT 0 CHECK (human IN (0, 1)), -- 1 = alguém mexeu: reprocessar preserva
      fingerprint   TEXT    NOT NULL,
      revision_id   INTEGER REFERENCES cms_revisions(id) ON DELETE SET NULL,
      version       INTEGER NOT NULL DEFAULT 1,
      CHECK (status <> 'rejected' OR reason IS NOT NULL)
    );
    CREATE INDEX idx_elements_document ON document_elements (document_id, first_seq);
    CREATE INDEX idx_elements_fingerprint ON document_elements (fingerprint);
    CREATE UNIQUE INDEX idx_elements_revision ON document_elements (revision_id) WHERE revision_id IS NOT NULL;

    -- Classificação: vários elementos curriculares por conteúdo, um principal.
    CREATE TABLE element_nodes (
      element_id INTEGER NOT NULL REFERENCES document_elements(id) ON DELETE CASCADE,
      node_id    INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      role       TEXT    NOT NULL CHECK (role IN ('primary', 'secondary', 'candidate', 'eliminated')),
      origin     TEXT    NOT NULL CHECK (origin IN ('engine', 'human')),
      score      REAL    NOT NULL DEFAULT 0,
      evidence   TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(evidence)),
      PRIMARY KEY (element_id, node_id)
    );
    CREATE UNIQUE INDEX idx_element_one_primary ON element_nodes (element_id) WHERE role = 'primary';
    CREATE INDEX idx_element_nodes_node ON element_nodes (node_id);

    CREATE TABLE element_duplicates (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      element_id  INTEGER NOT NULL REFERENCES document_elements(id) ON DELETE CASCADE,
      other_kind  TEXT    NOT NULL CHECK (other_kind IN ('element', 'question', 'lesson', 'revision')),
      other_id    INTEGER NOT NULL,
      match       TEXT    NOT NULL CHECK (match IN ('identical', 'equivalent', 'similar', 'excerpt')),
      score       REAL    NOT NULL,
      note        TEXT    NOT NULL DEFAULT '',
      decision    TEXT    CHECK (decision IN ('same', 'different')),
      decided_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      UNIQUE (element_id, other_kind, other_id)
    );

    -- Dicionário curricular. Rascunho não classifica: no máximo mostra candidatos.
    CREATE TABLE curriculum_terms (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      node_id     INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      kind        TEXT    NOT NULL CHECK (kind IN ('keyword', 'synonym', 'expression', 'ambiguous', 'exclusion')),
      term        TEXT    NOT NULL CHECK (length(term) BETWEEN 2 AND 120),
      term_key    TEXT    NOT NULL,
      status      TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'removed')),
      origin      TEXT    NOT NULL DEFAULT 'draft-file' CHECK (origin IN ('draft-file', 'human')),
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT,
      UNIQUE (node_id, kind, term_key)
    );

    -- Regras: combinações de termos, sem expressão regular livre. Só entram em uso depois de alguém ver o efeito DESTA versão.
    CREATE TABLE classification_rules (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      node_id      INTEGER NOT NULL REFERENCES curriculum_nodes(id),
      name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
      all_of       TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(all_of)),
      any_of       TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(any_of)),
      none_of      TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(none_of)),
      weight       INTEGER NOT NULL CHECK (weight BETWEEN 1 AND 10),
      status       TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'retired')),
      version      INTEGER NOT NULL DEFAULT 1,
      tested_version INTEGER,
      created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      activated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at   TEXT    NOT NULL
    );
    CREATE INDEX idx_rules_node ON classification_rules (node_id);
    CREATE TABLE engine_settings (key TEXT PRIMARY KEY, value REAL NOT NULL, updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
    INSERT INTO engine_settings (key, value) VALUES ('min_score', 4), ('margin', 0.25);
  `,
  verify(db: DatabaseSync): string[] {
    const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    const lost = n('SELECT COUNT(*) n FROM temp.before_sources b LEFT JOIN source_documents d ON d.id = b.id AND d.sha256 = b.sha256 AND length(d.data) = b.len WHERE d.id IS NULL');
    db.exec('DROP TABLE temp.before_sources'); return lost ? [`${lost} documento(s) não foram copiados por inteiro`] : [];
  },
};

/** Rastreabilidade: cada processamento vira uma versão consultável, cada mudança (regra, termo, ajuste, item) guarda o antes e o depois. */
export const engineHistory: Migration = {
  id: '0026_engine_history',
  sql: `
    -- A "versão das regras" é o id da última linha desta tabela: dicionário, regras e ajustes contam uma história só.
    CREATE TABLE engine_changes (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      kind      TEXT    NOT NULL CHECK (kind IN ('term', 'rule', 'settings', 'baseline')),
      action    TEXT    NOT NULL,
      target_id INTEGER,
      node_id   INTEGER REFERENCES curriculum_nodes(id),
      before    TEXT    CHECK (before IS NULL OR json_valid(before)),
      after     TEXT    CHECK (after IS NULL OR json_valid(after)),
      note      TEXT    NOT NULL DEFAULT '',
      actor_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX idx_engine_changes_node ON engine_changes (node_id, id);
    CREATE TRIGGER engine_changes_final BEFORE UPDATE OF kind, action, target_id, node_id, before, after, note, at ON engine_changes BEGIN SELECT RAISE(ABORT, 'o histórico não muda'); END;
    INSERT INTO engine_changes (kind, action, note) VALUES ('baseline', 'start', 'Estado do dicionário e das regras quando o histórico começou.');

    CREATE TABLE processing_runs (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id       INTEGER NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
      number            INTEGER NOT NULL,
      mode              TEXT    NOT NULL CHECK (mode IN ('full', 'structure', 'classify')),
      engine_version    TEXT    NOT NULL,
      knowledge_version INTEGER NOT NULL,           -- versão das regras e do dicionário (engine_changes.id)
      curriculum_version INTEGER NOT NULL,          -- versão da árvore (total de alterações registradas)
      requested_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
      started_at        TEXT    NOT NULL,
      finished_at       TEXT,
      status            TEXT    NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
      error             TEXT,
      before            BLOB,   -- resultado imediatamente ANTES (JSON comprimido)
      result            BLOB,   -- resultado DEPOIS
      UNIQUE (document_id, number)
    );
    CREATE TRIGGER processing_runs_final BEFORE UPDATE OF before, result, finished_at, engine_version, knowledge_version ON processing_runs WHEN OLD.status <> 'running' BEGIN SELECT RAISE(ABORT, 'o resultado de um processamento não muda'); END;

    -- Sem chave para o item: separar e unir substituem itens, e a história precisa sobreviver a eles.
    CREATE TABLE element_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
      element_id  INTEGER NOT NULL,
      action      TEXT    NOT NULL,
      note        TEXT    NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
      before      TEXT    CHECK (before IS NULL OR json_valid(before)),
      after       TEXT    CHECK (after IS NULL OR json_valid(after)),
      actor_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX idx_element_events ON element_events (element_id, id);
    CREATE INDEX idx_element_events_document ON element_events (document_id, id);
    CREATE TRIGGER element_events_final BEFORE UPDATE OF document_id, element_id, action, note, before, after, at ON element_events BEGIN SELECT RAISE(ABORT, 'o histórico não muda'); END;

    -- Quantas classificações confirmadas por pessoas a regra estragaria, segundo o último teste.
    ALTER TABLE classification_rules ADD COLUMN tested_harm INTEGER;
  `,
};
