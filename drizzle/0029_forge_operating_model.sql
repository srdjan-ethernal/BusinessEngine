CREATE TABLE IF NOT EXISTS forge_projects (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_blueprints (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,version INTEGER NOT NULL,data_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,version),FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_partners (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,name TEXT NOT NULL,company TEXT NOT NULL,email TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_pilots (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,blueprint_id TEXT NOT NULL REFERENCES forge_blueprints(id),status TEXT NOT NULL,data_json TEXT NOT NULL,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_events (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,kind TEXT NOT NULL,pilot_id TEXT,result_json TEXT NOT NULL,snapshot_json TEXT NOT NULL,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner_id,business_id,request_id),FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_video_reviews (
 post_id TEXT PRIMARY KEY REFERENCES marketing_posts(id) ON DELETE CASCADE,content_hash TEXT NOT NULL,actor_id TEXT NOT NULL,approved_at INTEGER NOT NULL
);
