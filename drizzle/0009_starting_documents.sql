CREATE TABLE IF NOT EXISTS starting_documents (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('business-plan','gtm')),filename TEXT NOT NULL,
 media_type TEXT NOT NULL,bytes BLOB NOT NULL,text_content TEXT NOT NULL,
 sha256 TEXT NOT NULL,page_count INTEGER,created_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS starting_documents_business ON starting_documents(owner_id,business_id,created_at);
