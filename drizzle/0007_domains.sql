CREATE TABLE IF NOT EXISTS domain_connections (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,secret_cipher TEXT NOT NULL,account TEXT NOT NULL,sandbox INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS campaign_domains (
 campaign_id TEXT PRIMARY KEY REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 mode TEXT NOT NULL CHECK(mode IN ('existing','buy')),website_url TEXT,quotes_json TEXT NOT NULL DEFAULT '[]',budget_cents INTEGER NOT NULL DEFAULT 0,checked_at INTEGER
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS domain_orders (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,domain TEXT NOT NULL,
 campaign_id TEXT NOT NULL,account TEXT NOT NULL,sandbox INTEGER NOT NULL,cost_cents INTEGER NOT NULL,years INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','registered','sandbox','uncertain')),remote_id TEXT,
 renewal_off INTEGER NOT NULL DEFAULT 0,message TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(domain,sandbox)
);
