CREATE TABLE IF NOT EXISTS crm_workspaces (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '',settings_json TEXT NOT NULL DEFAULT '{}',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_records (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('account','contact','task','comment','template','post','subscriber','campaign')),
 private_user_id TEXT NOT NULL DEFAULT '',claimed_by TEXT NOT NULL DEFAULT '',account_id TEXT,contact_id TEXT,parent_id TEXT,
 data_json TEXT NOT NULL,dedupe_key TEXT NOT NULL DEFAULT '',archived_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,actor_id TEXT NOT NULL,
 UNIQUE(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,business_id,account_id) REFERENCES crm_records(owner_id,business_id,id),
 FOREIGN KEY(owner_id,business_id,contact_id) REFERENCES crm_records(owner_id,business_id,id),
 FOREIGN KEY(owner_id,business_id,parent_id) REFERENCES crm_records(owner_id,business_id,id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crm_record_scope ON crm_records(owner_id,business_id,kind,private_user_id,archived_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS crm_record_identity ON crm_records(owner_id,business_id,kind,private_user_id,dedupe_key) WHERE dedupe_key!='';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_events (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,record_id TEXT,private_user_id TEXT NOT NULL DEFAULT '',event TEXT NOT NULL,details_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crm_event_scope ON crm_events(owner_id,business_id,private_user_id,created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_requests (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,id TEXT NOT NULL,payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_intros (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,account_id TEXT NOT NULL,contact_id TEXT NOT NULL,requester_id TEXT NOT NULL,introducer_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','accepted','completed','declined')),note TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,contact_id,requester_id,introducer_id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_imports (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,actor_id TEXT NOT NULL,source_name TEXT NOT NULL,source_hash TEXT NOT NULL,normalized_json TEXT NOT NULL,preview_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'preview' CHECK(status IN ('preview','committed')),created_at INTEGER NOT NULL,committed_at INTEGER,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_external_links (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,source_name TEXT NOT NULL,entity_kind TEXT NOT NULL,external_id TEXT NOT NULL,record_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,business_id,source_name,entity_kind,external_id),FOREIGN KEY(owner_id,business_id,record_id) REFERENCES crm_records(owner_id,business_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_sales_links (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,contact_id TEXT NOT NULL,workspace_id TEXT NOT NULL,opportunity_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,business_id,contact_id,workspace_id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_materials (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,filename TEXT NOT NULL,media_type TEXT NOT NULL,bytes BLOB,text_content TEXT NOT NULL,sha256 TEXT NOT NULL,source_ref_json TEXT NOT NULL DEFAULT '{}',
 created_at INTEGER NOT NULL,actor_id TEXT NOT NULL,FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_ai_jobs (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,actor_id TEXT NOT NULL,private_user_id TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','running','ready','failed','cancelled')),snapshot_json TEXT NOT NULL,response_json TEXT,error TEXT,
 provider TEXT NOT NULL,model TEXT NOT NULL,requests INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0,reserved_tokens INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_ai_requests (
 id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES crm_ai_jobs(id) ON DELETE CASCADE,reserved_tokens INTEGER NOT NULL,actual_tokens INTEGER,settlement_token TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crm_ai_scope ON crm_ai_jobs(owner_id,business_id,private_user_id,status);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_connections (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,provider TEXT NOT NULL CHECK(provider IN ('apollo','hunter')),secret_cipher TEXT NOT NULL,config_json TEXT NOT NULL DEFAULT '{}',updated_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,provider),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS crm_enrichments (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,contact_id TEXT NOT NULL,actor_id TEXT NOT NULL,private_user_id TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','ready','no_match','failed','unknown')),result_json TEXT NOT NULL DEFAULT '{}',source_hash TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
DROP TRIGGER IF EXISTS ai_logs_run_guard;
--> statement-breakpoint
CREATE TRIGGER ai_logs_run_guard BEFORE INSERT ON ai_communication_logs WHEN NOT EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=NEW.run_id AND r.owner_id=NEW.owner_id AND r.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=NEW.run_id AND p.owner_id=NEW.owner_id AND p.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM sales_ai_jobs s WHERE s.id=NEW.run_id AND s.owner_id=NEW.owner_id AND s.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM crm_ai_jobs c WHERE c.id=NEW.run_id AND c.owner_id=NEW.owner_id AND c.business_id=NEW.business_id) BEGIN SELECT RAISE(ABORT,'AI run not found'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS ai_logs_crm_deleted AFTER DELETE ON crm_ai_jobs BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crm_ai_due ON crm_ai_jobs(status,created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crm_enrichment_scope ON crm_enrichments(owner_id,business_id,created_at,provider);
