import Database from 'better-sqlite3';

export function runMigrations(db: Database.Database, embeddingDimensions: number): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      checksum TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      text TEXT NOT NULL,
      source TEXT,
      doc_id TEXT
    );

    CREATE TABLE IF NOT EXISTS index_state (
      path TEXT PRIMARY KEY,
      last_indexed TEXT NOT NULL,
      checksum TEXT NOT NULL
    );
  `);

  // `CREATE TABLE IF NOT EXISTS` cannot add columns to an existing table, and
  // SQLite has no `ADD COLUMN IF NOT EXISTS`.
  addMissingChunkColumns(db);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_chunks_article_id ON chunks(article_id);
    CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS index_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Trace store. Payloads only ever read back whole are kept as JSON text.
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      question TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('finished', 'failed')),
      answer_json TEXT,
      citations_json TEXT NOT NULL,
      events_json TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      -- Nullable: an unpriced model makes a run's cost unknown, not zero.
      -- See src/config/model-prices.ts.
      cost_usd REAL,
      latency_ms INTEGER NOT NULL,
      models_json TEXT NOT NULL,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS run_spans (
      span_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
      parent_span_id TEXT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('run', 'node', 'tool', 'llm')),
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      error TEXT,
      attributes_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_run_spans_run_id ON run_spans(run_id);
    CREATE INDEX IF NOT EXISTS idx_runs_started_at ON runs(started_at DESC);
  `);

  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
      chunk_id INTEGER PRIMARY KEY,
      embedding FLOAT[${embeddingDimensions}]
    );
  `);

  // Long-term memory gets its own tables, not rows in `chunks`: `all_sources_search`
  // has no source filter, so a fact there would be retrieved and cited as a document.
  // Same embedding dimensions, so the `index_meta` identity guard covers it too.
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      text TEXT NOT NULL,
      kind TEXT NOT NULL,
      -- 0..1, assigned at extraction. Below MEMORY_IMPORTANCE_FLOOR a candidate
      -- never reaches this table at all, so every row here cleared the bar.
      importance REAL NOT NULL,
      -- Incremented when the same fact is stated again, instead of inserting a duplicate.
      access_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      -- When the fact was last *retrieved into a run*, which is a different
      -- question from when it was last written. Decay is measured from this:
      -- a fact nobody's questions ever touch is the one worth forgetting.
      last_used_at TEXT,
      source_run_id TEXT NOT NULL,
      source_session_id TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_memory_facts_used ON memory_facts(last_used_at);

    -- Cumulative funnel counters, in a table so they survive a deploy: a retention
    -- rate only means something over many runs.
    CREATE TABLE IF NOT EXISTS memory_funnel (
      stage TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0
    );
  `);

  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS vec_memory_facts USING vec0(
      fact_id INTEGER PRIMARY KEY,
      embedding FLOAT[${embeddingDimensions}]
    );
  `);
}

/** No backfill needed: old rows carry NULL until a reindex rewrites their chunks. */
function addMissingChunkColumns(db: Database.Database): void {
  const existing = new Set(
    db
      .prepare<[], { name: string }>(`PRAGMA table_info(chunks)`)
      .all()
      .map((c) => c.name),
  );

  if (!existing.has('source')) db.exec(`ALTER TABLE chunks ADD COLUMN source TEXT`);
  if (!existing.has('doc_id')) db.exec(`ALTER TABLE chunks ADD COLUMN doc_id TEXT`);
}
