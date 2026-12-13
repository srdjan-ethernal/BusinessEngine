CREATE TABLE IF NOT EXISTS project_limits (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 request_limit INTEGER CHECK(request_limit BETWEEN 1 AND 10000000),
 token_limit INTEGER CHECK(token_limit BETWEEN 1 AND 10000000000),
 media_limit INTEGER CHECK(media_limit BETWEEN 1 AND 100000),
 revision INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,actor_id TEXT,
 PRIMARY KEY(owner_id,business_id),
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS project_price_rates (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('openai','gemini','munito')),
 model TEXT NOT NULL,input_usd_per_million REAL NOT NULL CHECK(input_usd_per_million>=0),
 output_usd_per_million REAL NOT NULL CHECK(output_usd_per_million>=0),
 source TEXT NOT NULL,as_of TEXT NOT NULL,created_at INTEGER NOT NULL,actor_id TEXT,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_price_latest ON project_price_rates(owner_id,business_id,provider,model,created_at DESC);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS pmf_project_usage ON pmf_runs(owner_id,business_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_project_usage ON sales_ai_jobs(owner_id,business_id);
