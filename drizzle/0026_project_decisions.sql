CREATE TABLE IF NOT EXISTS project_decisions (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 UNIQUE(owner_id,business_id,id),
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_decision_versions (
 decision_id TEXT NOT NULL REFERENCES project_decisions(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version>0),thesis_id TEXT NOT NULL REFERENCES project_theses(id),
 status TEXT NOT NULL CHECK(status IN ('proposed','decided','withdrawn')),
 data_json TEXT NOT NULL,snapshot_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(decision_id,version)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_decision_scope ON project_decisions(owner_id,business_id);
