CREATE TABLE IF NOT EXISTS website_contexts (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,website_url TEXT NOT NULL,snapshot_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,website_url),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
