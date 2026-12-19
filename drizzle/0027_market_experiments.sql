CREATE TABLE IF NOT EXISTS market_experiments (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 UNIQUE(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_experiment_versions (
 experiment_id TEXT NOT NULL REFERENCES market_experiments(id) ON DELETE CASCADE,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('draft','active','paused','completed','cancelled')),
 data_json TEXT NOT NULL,context_json TEXT NOT NULL,started_at INTEGER,ended_at INTEGER,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(experiment_id,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_source_links (
 id TEXT PRIMARY KEY,experiment_id TEXT NOT NULL REFERENCES market_experiments(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('campaign','lead','opportunity')),source_id TEXT NOT NULL,context_json TEXT NOT NULL,
 excluded_at INTEGER,exclude_reason TEXT,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(experiment_id,kind,source_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_interviews (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,experiment_id TEXT NOT NULL,
 private_user_id TEXT NOT NULL DEFAULT '',contact_id TEXT,
 UNIQUE(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id,experiment_id) REFERENCES market_experiments(owner_id,business_id,id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,business_id,contact_id) REFERENCES crm_records(owner_id,business_id,id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_interview_versions (
 interview_id TEXT NOT NULL REFERENCES market_interviews(id) ON DELETE CASCADE,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('planned','completed','cancelled')),data_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(interview_id,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_interview_publications (
 id TEXT PRIMARY KEY,interview_id TEXT NOT NULL REFERENCES market_interviews(id) ON DELETE CASCADE,interview_version INTEGER NOT NULL,
 evidence_id TEXT NOT NULL REFERENCES project_evidence(id),data_json TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(interview_id,interview_version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_observations (
 id TEXT PRIMARY KEY,experiment_id TEXT NOT NULL REFERENCES market_experiments(id) ON DELETE CASCADE,
 value INTEGER NOT NULL CHECK(value>=0),observed_on TEXT NOT NULL,note TEXT NOT NULL,evidence_id TEXT,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS market_conclusions (
 id TEXT PRIMARY KEY,experiment_id TEXT NOT NULL UNIQUE REFERENCES market_experiments(id) ON DELETE CASCADE,
 tested_version INTEGER NOT NULL,outcome TEXT NOT NULL CHECK(outcome IN ('continue','pivot','stop','inconclusive')),
 result_json TEXT NOT NULL,decision_id TEXT NOT NULL REFERENCES project_decisions(id),evidence_id TEXT NOT NULL REFERENCES project_evidence(id),
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS market_experiment_scope ON market_experiments(owner_id,business_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS market_interview_scope ON market_interviews(owner_id,business_id,experiment_id,private_user_id);
