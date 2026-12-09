ALTER TABLE pmf_runs ADD COLUMN stage INTEGER NOT NULL DEFAULT 1 CHECK(stage BETWEEN 1 AND 4);
--> statement-breakpoint
DROP INDEX IF EXISTS pmf_active_business;
--> statement-breakpoint
CREATE UNIQUE INDEX pmf_active_business ON pmf_runs(owner_id,business_id,stage) WHERE status != 'superseded';
