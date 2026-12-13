CREATE TABLE IF NOT EXISTS project_pilot_events (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('useful_result','decision','experiment_completed','manual_intervention')),
  stage INTEGER NOT NULL CHECK(stage BETWEEN 0 AND 4),
  minutes INTEGER NOT NULL DEFAULT 0 CHECK(minutes BETWEEN 0 AND 1440),
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  usage_type TEXT NOT NULL DEFAULT 'unclassified' CHECK(usage_type IN ('unclassified','internal_pilot','customer_project','simulation')),
  actor_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(owner_id,business_id,id),
  FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_pilot_recent ON project_pilot_events(owner_id,business_id,created_at);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS project_stage_events (
  owner_id TEXT NOT NULL, business_id TEXT NOT NULL, id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK(stage BETWEEN 1 AND 4),
  kind TEXT NOT NULL CHECK(kind IN ('started','paused','prepared','completed')),
  recorded_at INTEGER NOT NULL,
  PRIMARY KEY(owner_id,business_id,id),
  FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_stage_timeline ON project_stage_events(owner_id,business_id,stage,recorded_at);
--> statement-breakpoint
