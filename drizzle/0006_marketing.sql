CREATE TABLE IF NOT EXISTS marketing_campaigns (
 id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,idea_id INTEGER NOT NULL,
 public_token TEXT NOT NULL UNIQUE,content_json TEXT NOT NULL,catalogue_json TEXT NOT NULL,
 published_at INTEGER,automation_enabled INTEGER NOT NULL DEFAULT 0,
 mutation_token TEXT NOT NULL DEFAULT '',last_sync_at INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(run_id,idea_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_posts (
 id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,platform TEXT NOT NULL CHECK(platform IN ('linkedin','facebook','instagram','x','tiktok','youtube')),
 content_json TEXT NOT NULL,media_json TEXT NOT NULL DEFAULT '[]',account_json TEXT NOT NULL DEFAULT '{}',
 scheduled_at INTEGER,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','publishing','submitted','published','failed','uncertain','cancelled')),
 remote_id TEXT,remote_url TEXT,last_error TEXT,claim_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,UNIQUE(campaign_id,ordinal)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS marketing_posts_due ON marketing_posts(status,scheduled_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_connections (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,secret_cipher TEXT NOT NULL,accounts_json TEXT NOT NULL,
 updated_at INTEGER NOT NULL,PRIMARY KEY(owner_id,business_id),
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_traffic (
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 day TEXT NOT NULL,source TEXT NOT NULL,requests INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(campaign_id,day,source)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_leads (
 id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 name TEXT NOT NULL,email TEXT NOT NULL,message TEXT NOT NULL,source TEXT NOT NULL,created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_events (
 id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 post_id TEXT,event TEXT NOT NULL,details_json TEXT NOT NULL,created_at INTEGER NOT NULL
);
