CREATE TABLE IF NOT EXISTS sales_email_settings (
 workspace_id TEXT PRIMARY KEY REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),signature TEXT NOT NULL DEFAULT '',
 daily_limit INTEGER NOT NULL DEFAULT 25 CHECK(daily_limit BETWEEN 1 AND 1000),first_delay_minutes INTEGER NOT NULL DEFAULT 5 CHECK(first_delay_minutes BETWEEN 0 AND 1440),updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_email_sequences (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 opportunity_id TEXT NOT NULL,job_id TEXT NOT NULL REFERENCES sales_ai_jobs(id) ON DELETE CASCADE,
 recipient TEXT NOT NULL,reply_token TEXT NOT NULL UNIQUE,unsubscribe_token TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','stopped','complete')),stop_reason TEXT,
 input_hash TEXT NOT NULL,connector_hash TEXT NOT NULL,first_sent_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_email_outbox (
 id TEXT PRIMARY KEY,sequence_id TEXT NOT NULL REFERENCES sales_email_sequences(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,day_offset INTEGER NOT NULL,payload_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','sending','accepted','delivered','bounced','complained','failed','uncertain','cancelled')),
 due_at INTEGER,attempts INTEGER NOT NULL DEFAULT 0,first_attempt_at INTEGER,provider_id TEXT UNIQUE,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,
 accepted_at INTEGER,delivered_at INTEGER,last_error TEXT,uncertain_since INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(sequence_id,ordinal)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_email_due ON sales_email_outbox(status,due_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_email_attempts (
 id TEXT PRIMARY KEY,outbox_id TEXT NOT NULL REFERENCES sales_email_outbox(id) ON DELETE CASCADE,
 outcome TEXT NOT NULL DEFAULT 'pending',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_email_suppressions (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,email TEXT NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,email),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_email_events (
 id TEXT PRIMARY KEY,sequence_id TEXT REFERENCES sales_email_sequences(id) ON DELETE CASCADE,
 outbox_id TEXT REFERENCES sales_email_outbox(id) ON DELETE CASCADE,
 provider_id TEXT,reply_token TEXT,outbox_tag TEXT,event TEXT NOT NULL,applied INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_email_event_lookup ON sales_email_events(applied,provider_id);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sales_email_active_sequence ON sales_email_sequences(workspace_id,opportunity_id) WHERE status='active';
