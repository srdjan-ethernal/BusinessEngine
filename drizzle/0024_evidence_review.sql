CREATE TABLE IF NOT EXISTS project_evidence_details (
 evidence_id TEXT PRIMARY KEY REFERENCES project_evidence(id) ON DELETE CASCADE,
 source_type TEXT NOT NULL DEFAULT 'unknown',publication_year INTEGER,region TEXT NOT NULL DEFAULT '',unit TEXT NOT NULL DEFAULT '',source_ref_json TEXT NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_evidence_reviews (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,evidence_id TEXT NOT NULL REFERENCES project_evidence(id) ON DELETE CASCADE,
 claim_id TEXT NOT NULL,claim_version INTEGER NOT NULL,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('supports','opposes','insufficient','unavailable')),reason TEXT NOT NULL,quotation TEXT NOT NULL,
 quotation_origin TEXT NOT NULL CHECK(quotation_origin IN ('recorded_excerpt','fetched_snapshot','manual_reference')),fetch_id TEXT,
 metadata_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(evidence_id,claim_id,claim_version,version),FOREIGN KEY(claim_id,claim_version) REFERENCES project_claim_versions(claim_id,version) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_evidence_fetches (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,evidence_id TEXT NOT NULL REFERENCES project_evidence(id) ON DELETE CASCADE,
 status TEXT NOT NULL CHECK(status IN ('pending','ready','unavailable')),original_url TEXT NOT NULL,final_url TEXT NOT NULL DEFAULT '',
 text_content TEXT NOT NULL DEFAULT '',content_hash TEXT NOT NULL DEFAULT '',started_at INTEGER NOT NULL,captured_at INTEGER,actor_id TEXT NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS evidence_review_lookup ON project_evidence_reviews(owner_id,business_id,evidence_id,claim_id,claim_version,version);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS evidence_fetch_lookup ON project_evidence_fetches(owner_id,business_id,evidence_id,started_at);
