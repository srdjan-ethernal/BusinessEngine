CREATE TABLE IF NOT EXISTS sales_workspaces (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,source_token TEXT NOT NULL,
 candidates_json TEXT NOT NULL,legacy_output_json TEXT,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 revision INTEGER NOT NULL DEFAULT 1,mutation_token TEXT NOT NULL,finalized_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sales_active_business ON sales_workspaces(owner_id,business_id) WHERE status='active';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_business_history ON sales_workspaces(owner_id,business_id,created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_opportunities (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,candidate_id INTEGER NOT NULL,
 name TEXT NOT NULL,company TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '',
 stage TEXT NOT NULL DEFAULT 'new' CHECK(stage IN ('new','qualified','proposal','negotiation','won','lost')),
 estimated_cents INTEGER NOT NULL DEFAULT 0 CHECK(estimated_cents>=0),follow_up TEXT NOT NULL DEFAULT '',expected_close TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',lost_reason TEXT NOT NULL DEFAULT '',source_lead_id TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(workspace_id,id),UNIQUE(workspace_id,source_lead_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_opportunity_pipeline ON sales_opportunities(workspace_id,stage,follow_up);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_quotes (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,opportunity_id TEXT NOT NULL,
 reference TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','accepted','rejected','cancelled')),
 items_json TEXT NOT NULL,total_cents INTEGER NOT NULL CHECK(total_cents>0),valid_until TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,accepted_at INTEGER,
 UNIQUE(workspace_id,id),UNIQUE(workspace_id,reference),
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sales_one_accepted_quote ON sales_quotes(workspace_id,opportunity_id) WHERE status='accepted';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_receipts (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,quote_id TEXT NOT NULL,
 reference TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),received_on TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'recorded' CHECK(status IN ('recorded','voided')),void_reason TEXT,created_at INTEGER NOT NULL,voided_at INTEGER,
 FOREIGN KEY(workspace_id,quote_id) REFERENCES sales_quotes(workspace_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sales_receipt_reference ON sales_receipts(workspace_id,reference) WHERE status='recorded';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sales_activities (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,opportunity_id TEXT,
 event TEXT NOT NULL,details_json TEXT NOT NULL DEFAULT '{}',created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sales_activity_recent ON sales_activities(workspace_id,created_at DESC);
