
CREATE TABLE IF NOT EXISTS public_form_limits (
 bucket TEXT PRIMARY KEY,window INTEGER NOT NULL,attempts INTEGER NOT NULL,ceiling INTEGER NOT NULL,expires_at INTEGER NOT NULL,
 CONSTRAINT public_form_capacity CHECK(attempts<=ceiling)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS public_form_expiry ON public_form_limits(expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_visitors (
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 day TEXT NOT NULL,visitor_hash TEXT NOT NULL,source TEXT NOT NULL,
 PRIMARY KEY(campaign_id,day,visitor_hash)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS marketing_lead_reviews (
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 email TEXT NOT NULL,qualified INTEGER NOT NULL CHECK(qualified IN (0,1)),reviewed_at INTEGER NOT NULL,
 PRIMARY KEY(campaign_id,email)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_email_approvals (
 sequence_id TEXT PRIMARY KEY REFERENCES sales_email_sequences(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL,recipient TEXT NOT NULL,input_hash TEXT NOT NULL,connector_hash TEXT NOT NULL,
 payload_hash TEXT NOT NULL,approved_at INTEGER NOT NULL
);
--> statement-breakpoint
