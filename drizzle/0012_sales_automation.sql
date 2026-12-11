CREATE TABLE IF NOT EXISTS sales_automation_settings (
 workspace_id TEXT PRIMARY KEY REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_ai_jobs (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,opportunity_id TEXT NOT NULL,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','running','ready','failed','cancelled')),
 automatic INTEGER NOT NULL DEFAULT 0 CHECK(automatic IN (0,1)),input_hash TEXT NOT NULL,snapshot_json TEXT NOT NULL,
 provider TEXT NOT NULL,model TEXT NOT NULL,response_json TEXT,quote_id TEXT REFERENCES sales_quotes(id) ON DELETE SET NULL,error TEXT,retry_at INTEGER,
 requests INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0,
 reserved_tokens INTEGER NOT NULL DEFAULT 0,token_limit INTEGER NOT NULL,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(workspace_id,opportunity_id,version),
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sales_ai_pending ON sales_ai_jobs(workspace_id,opportunity_id) WHERE status IN ('queued','running');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_ai_queue ON sales_ai_jobs(status,retry_at,created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_ai_requests (
 id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES sales_ai_jobs(id) ON DELETE CASCADE,
 reserved_tokens INTEGER NOT NULL,actual_tokens INTEGER,settlement_token TEXT,created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_followups (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 opportunity_id TEXT NOT NULL,job_id TEXT NOT NULL REFERENCES sales_ai_jobs(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,day_offset INTEGER NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','handled','dismissed')),
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(job_id,ordinal),FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_followups_opportunity ON sales_followups(workspace_id,opportunity_id,created_at);
--> statement-breakpoint
DROP TRIGGER IF EXISTS ai_logs_run_guard;
--> statement-breakpoint
CREATE TRIGGER ai_logs_run_guard BEFORE INSERT ON ai_communication_logs WHEN NOT EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=NEW.run_id AND r.owner_id=NEW.owner_id AND r.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=NEW.run_id AND p.owner_id=NEW.owner_id AND p.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM sales_ai_jobs s WHERE s.id=NEW.run_id AND s.owner_id=NEW.owner_id AND s.business_id=NEW.business_id) BEGIN SELECT RAISE(ABORT,'AI run not found'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS ai_logs_sales_deleted AFTER DELETE ON sales_ai_jobs BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;
