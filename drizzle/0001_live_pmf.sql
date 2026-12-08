CREATE TABLE IF NOT EXISTS pmf_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  brief_hash TEXT NOT NULL,
  job_token TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','paused','complete','superseded')),
  lease_token TEXT NOT NULL DEFAULT '',
  lease_expires INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  progress_json TEXT NOT NULL DEFAULT '{}',
  config_json TEXT NOT NULL DEFAULT '{}',
  requests INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  reserved_tokens INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  search_calls INTEGER NOT NULL DEFAULT 0,
  request_limit INTEGER NOT NULL,
  token_limit INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS pmf_active_business ON pmf_runs(owner_id,business_id) WHERE status != 'superseded';
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pmf_checkpoints (
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  task_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(run_id,task_key)
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pmf_requests (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  reserved_tokens INTEGER NOT NULL,
  actual_tokens INTEGER,
  status TEXT NOT NULL CHECK(status IN ('reserved','settled')),
  settlement_token TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS stage_metadata (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  PRIMARY KEY(owner_id,business_id,stage),
  FOREIGN KEY(owner_id,business_id,stage) REFERENCES stage_outputs(owner_id,business_id,stage) ON DELETE CASCADE
);
--> statement-breakpoint
