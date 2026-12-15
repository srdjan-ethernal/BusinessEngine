CREATE TABLE IF NOT EXISTS project_knowledge (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_theses (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,version INTEGER NOT NULL,data_json TEXT NOT NULL,change_reason TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,version),FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_evidence (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('public_source','founder_record','calculation','model_output','experiment_record')),
 title TEXT NOT NULL,url TEXT NOT NULL,excerpt TEXT NOT NULL,observed_on TEXT NOT NULL,limitations TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_claims (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_claim_versions (
 claim_id TEXT NOT NULL REFERENCES project_claims(id) ON DELETE CASCADE,version INTEGER NOT NULL,thesis_id TEXT NOT NULL REFERENCES project_theses(id),
 kind TEXT NOT NULL CHECK(kind IN ('sourced_statement','calculation','founder_input','model_estimate','experiment_result')),
 statement TEXT NOT NULL,rationale TEXT NOT NULL,risks TEXT NOT NULL,decision_notes TEXT NOT NULL,output_refs_json TEXT NOT NULL,change_reason TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(claim_id,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_claim_evidence (
 claim_id TEXT NOT NULL,claim_version INTEGER NOT NULL,evidence_id TEXT NOT NULL REFERENCES project_evidence(id),
 relation TEXT NOT NULL CHECK(relation IN ('supports','opposes','context')),reason TEXT NOT NULL,
 PRIMARY KEY(claim_id,claim_version,evidence_id),FOREIGN KEY(claim_id,claim_version) REFERENCES project_claim_versions(claim_id,version) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_knowledge_requests (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,id TEXT NOT NULL,payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_evidence_lookup ON project_evidence(owner_id,business_id,created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_claim_lookup ON project_claims(owner_id,business_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_claim_thesis ON project_claim_versions(thesis_id);
