CREATE TABLE IF NOT EXISTS marketing_media_jobs (
 id TEXT PRIMARY KEY,post_id TEXT NOT NULL REFERENCES marketing_posts(id) ON DELETE CASCADE,
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('image','video')),version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','running','ready','approved','rejected','failed','uncertain','cancelled')),
 input_json TEXT NOT NULL,input_hash TEXT NOT NULL,connection_hash TEXT NOT NULL,content_hash TEXT NOT NULL,
 media_id TEXT,media_url TEXT,error TEXT,approved_hash TEXT,approved_at INTEGER,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(post_id,version)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS marketing_media_active_post ON marketing_media_jobs(post_id) WHERE status IN ('queued','running');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS marketing_media_due ON marketing_media_jobs(status,created_at);
