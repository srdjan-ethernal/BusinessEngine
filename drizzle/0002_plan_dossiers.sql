CREATE TABLE IF NOT EXISTS plan_dossiers (
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  idea_id INTEGER NOT NULL CHECK (idea_id BETWEEN 1 AND 100),
  document_json TEXT NOT NULL,
  pdf_bytes BLOB NOT NULL,
  page_count INTEGER NOT NULL CHECK (page_count BETWEEN 20 AND 30),
  generated_at TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini')),
  model TEXT NOT NULL,
  PRIMARY KEY (run_id, idea_id),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS plan_dossiers_business ON plan_dossiers(owner_id, business_id, run_id);
