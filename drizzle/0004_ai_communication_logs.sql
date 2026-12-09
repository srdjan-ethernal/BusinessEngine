CREATE TABLE IF NOT EXISTS ai_communication_logs (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  call_id TEXT,
  task_key TEXT,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'munito', 'tavily')),
  model TEXT,
  event TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  duration_ms INTEGER,
  http_status INTEGER,
  reservation_id TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  total_tokens INTEGER,
  endpoint TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  payload_json TEXT NOT NULL DEFAULT 'null',
  payload_truncated INTEGER NOT NULL DEFAULT 0 CHECK (payload_truncated IN (0, 1)),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_owner_recent ON ai_communication_logs(owner_id, created_at DESC, sequence DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_business_recent ON ai_communication_logs(owner_id, business_id, created_at DESC, sequence DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_run_call ON ai_communication_logs(owner_id, run_id, call_id, sequence);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_call_recent ON ai_communication_logs(owner_id, call_id, created_at DESC, sequence DESC);
