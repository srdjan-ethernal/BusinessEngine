CREATE TABLE IF NOT EXISTS businesses (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  mutation_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS jobs (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 4),
  status TEXT NOT NULL CHECK (status IN ('idle', 'running', 'paused', 'complete')),
  started_at INTEGER NOT NULL DEFAULT 0,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  token TEXT NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, business_id, stage),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status, owner_id, started_at);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS stage_outputs (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 4),
  provider TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  ideas_json TEXT NOT NULL,
  selected_ids_json TEXT NOT NULL,
  PRIMARY KEY (owner_id, business_id, stage),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS idea_evaluations (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL,
  idea_id INTEGER NOT NULL CHECK (idea_id BETWEEN 1 AND 100),
  ratings_json TEXT NOT NULL,
  provider TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, business_id, stage, idea_id),
  FOREIGN KEY (owner_id, business_id, stage)
    REFERENCES stage_outputs(owner_id, business_id, stage) ON DELETE CASCADE
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS workspace_imports (
  owner_id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
