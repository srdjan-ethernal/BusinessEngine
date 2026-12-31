CREATE TABLE IF NOT EXISTS project_finance (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 200),mutation_token TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_finance_versions (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 200),
 request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,data_json TEXT NOT NULL,result_json TEXT NOT NULL,context_json TEXT NOT NULL,
 change_reason TEXT NOT NULL,actor_id TEXT NOT NULL,saved_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,version),UNIQUE(owner_id,business_id,request_id),
 FOREIGN KEY(owner_id,business_id) REFERENCES project_finance(owner_id,business_id) ON DELETE CASCADE
);
