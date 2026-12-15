DROP TRIGGER IF EXISTS ai_logs_crm_deleted;
--> statement-breakpoint
DROP TRIGGER IF EXISTS ai_logs_sales_deleted;
--> statement-breakpoint
DROP TRIGGER IF EXISTS ai_logs_research_deleted;
--> statement-breakpoint
DROP TRIGGER IF EXISTS ai_logs_pitch_deleted;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_pitches (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('marketing','sales','investor')),
 version INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('queued','running','ready','failed')),
 snapshot_revision INTEGER NOT NULL,input_hash TEXT NOT NULL,snapshot_json TEXT NOT NULL,instructions TEXT NOT NULL DEFAULT '',
 provider TEXT NOT NULL,model TEXT NOT NULL,response_json TEXT,pdf BLOB,page_count INTEGER,error TEXT,
 requests INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0,
 reserved_tokens INTEGER NOT NULL DEFAULT 0,token_limit INTEGER NOT NULL,lease_expires INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,kind,version),
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS pitches_active ON project_pitches(owner_id,business_id,kind) WHERE status IN ('queued','running');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pitches_recent ON project_pitches(owner_id,business_id,created_at DESC);
--> statement-breakpoint
CREATE TABLE ai_communication_logs_new (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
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
INSERT INTO ai_communication_logs_new SELECT * FROM ai_communication_logs;
--> statement-breakpoint
DROP TABLE ai_communication_logs;
--> statement-breakpoint
ALTER TABLE ai_communication_logs_new RENAME TO ai_communication_logs;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_owner_recent ON ai_communication_logs(owner_id, created_at DESC, sequence DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_business_recent ON ai_communication_logs(owner_id, business_id, created_at DESC, sequence DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_run_call ON ai_communication_logs(owner_id, run_id, call_id, sequence);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_logs_call_recent ON ai_communication_logs(owner_id, call_id, created_at DESC, sequence DESC);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS ai_logs_research_deleted AFTER DELETE ON pmf_runs BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS ai_logs_pitch_deleted AFTER DELETE ON project_pitches BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pitch_model_requests (
 id TEXT PRIMARY KEY,pitch_id TEXT NOT NULL REFERENCES project_pitches(id) ON DELETE CASCADE,
 reserved_tokens INTEGER NOT NULL,actual_tokens INTEGER,settlement_token TEXT,created_at INTEGER NOT NULL
);


--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS ai_logs_run_guard BEFORE INSERT ON ai_communication_logs WHEN NOT EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=NEW.run_id AND r.owner_id=NEW.owner_id AND r.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=NEW.run_id AND p.owner_id=NEW.owner_id AND p.business_id=NEW.business_id) BEGIN SELECT RAISE(ABORT,'AI run not found'); END;
