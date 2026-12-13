CREATE TABLE IF NOT EXISTS comparative_pilots (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,name TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,mutation_token TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,actor_id TEXT,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS comparative_pilots_project ON comparative_pilots(owner_id,business_id,created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_cases (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 case_key TEXT NOT NULL,title TEXT NOT NULL,current_version INTEGER NOT NULL DEFAULT 1,UNIQUE(pilot_id,case_key)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_briefs (
 case_id TEXT NOT NULL REFERENCES comparative_cases(id) ON DELETE CASCADE,version INTEGER NOT NULL,
 brief TEXT NOT NULL,sharing_allowed INTEGER NOT NULL DEFAULT 0 CHECK(sharing_allowed IN(0,1)),created_at INTEGER NOT NULL,actor_id TEXT,
 PRIMARY KEY(case_id,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_tools (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 name TEXT NOT NULL,version TEXT NOT NULL,alias TEXT NOT NULL,created_at INTEGER NOT NULL,actor_id TEXT,
 UNIQUE(pilot_id,name,version),UNIQUE(pilot_id,alias)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_entries (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 case_id TEXT NOT NULL,case_version INTEGER NOT NULL,tool_id TEXT NOT NULL REFERENCES comparative_tools(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,output_text TEXT NOT NULL,output_hash TEXT NOT NULL,source_notes TEXT NOT NULL,
 provenance TEXT NOT NULL CHECK(provenance IN('real_provider','controlled_test','manual_copy')),
 produced_on TEXT NOT NULL,active_minutes INTEGER,elapsed_minutes INTEGER,cost_cents INTEGER,cost_currency TEXT,
 cost_kind TEXT NOT NULL CHECK(cost_kind IN('unknown','estimate','invoice')),cost_source TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,actor_id TEXT,
 FOREIGN KEY(case_id,case_version) REFERENCES comparative_briefs(case_id,version) ON DELETE CASCADE,
 UNIQUE(case_id,case_version,tool_id,version)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS comparative_entries_pilot ON comparative_entries(pilot_id,case_id,case_version,tool_id,version);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_reviews (
 id TEXT PRIMARY KEY,entry_id TEXT NOT NULL REFERENCES comparative_entries(id) ON DELETE CASCADE,
 actor_id TEXT NOT NULL,version INTEGER NOT NULL,ratings_json TEXT NOT NULL,
 review_mode TEXT NOT NULL CHECK(review_mode IN('blind','open')),active_minutes INTEGER,created_at INTEGER NOT NULL,
 UNIQUE(entry_id,actor_id,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_reports (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,pilot_revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,created_at INTEGER NOT NULL,actor_id TEXT,
 UNIQUE(pilot_id,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS comparative_mutations (
 pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,id TEXT NOT NULL,
 payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(pilot_id,id)
);
