PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_data_migrations (
  id TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_platform_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_platform_admin IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS company_memberships (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(company_id,user_id)
);

CREATE TRIGGER IF NOT EXISTS users_keep_last_platform_admin
BEFORE UPDATE OF active,is_platform_admin ON users
WHEN OLD.active=1 AND OLD.is_platform_admin=1 AND (NEW.active=0 OR NEW.is_platform_admin=0)
AND NOT EXISTS(SELECT 1 FROM users WHERE id!=OLD.id AND active=1 AND is_platform_admin=1)
BEGIN
  SELECT RAISE(ABORT,'last_platform_admin');
END;
CREATE INDEX IF NOT EXISTS company_memberships_user ON company_memberships(user_id,company_id);

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,user_id) REFERENCES company_memberships(company_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS user_sessions_expiry ON user_sessions(expires_at);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT NOT NULL,
  window_id INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY(key,window_id)
);

CREATE TABLE IF NOT EXISTS businesses (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  mutation_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);

CREATE TABLE IF NOT EXISTS jobs (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 4),
  status TEXT NOT NULL CHECK (status IN ('idle', 'running', 'paused', 'complete')),
  started_at INTEGER NOT NULL DEFAULT 0,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  token TEXT NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, business_id, stage),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status, owner_id, started_at);

CREATE TABLE IF NOT EXISTS stage_outputs (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 4),
  provider TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  ideas_json TEXT NOT NULL,
  selected_ids_json TEXT NOT NULL,
  PRIMARY KEY (owner_id, business_id, stage),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS idea_evaluations (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL,
  idea_id INTEGER NOT NULL CHECK (idea_id BETWEEN 1 AND 100),
  ratings_json TEXT NOT NULL,
  provider TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, business_id, stage, idea_id),
  FOREIGN KEY (owner_id, business_id, stage)
    REFERENCES stage_outputs(owner_id, business_id, stage) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_imports (
  owner_id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pmf_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  brief_hash TEXT NOT NULL,
  job_token TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','paused','complete','superseded')),
  lease_token TEXT NOT NULL DEFAULT '',
  lease_expires INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  progress_json TEXT NOT NULL DEFAULT '{}',
  config_json TEXT NOT NULL DEFAULT '{}',
  requests INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  reserved_tokens INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  search_calls INTEGER NOT NULL DEFAULT 0,
  request_limit INTEGER NOT NULL,
  token_limit INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  stage INTEGER NOT NULL DEFAULT 1 CHECK(stage BETWEEN 1 AND 4),
  FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS pmf_active_business ON pmf_runs(owner_id,business_id,stage) WHERE status != 'superseded';

CREATE TABLE IF NOT EXISTS pmf_checkpoints (
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  task_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(run_id,task_key)
);

CREATE TABLE IF NOT EXISTS pmf_requests (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  reserved_tokens INTEGER NOT NULL,
  actual_tokens INTEGER,
  status TEXT NOT NULL CHECK(status IN ('reserved','settled')),
  settlement_token TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stage_metadata (
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  stage INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  PRIMARY KEY(owner_id,business_id,stage),
  FOREIGN KEY(owner_id,business_id,stage) REFERENCES stage_outputs(owner_id,business_id,stage) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS plan_dossiers (
  run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  idea_id INTEGER NOT NULL CHECK (idea_id BETWEEN 1 AND 100),
  document_json TEXT NOT NULL,
  pdf_bytes BLOB NOT NULL,
  page_count INTEGER NOT NULL CHECK (page_count > 0),
  generated_at TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'munito')),
  model TEXT NOT NULL,
  PRIMARY KEY (run_id, idea_id),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS plan_dossiers_business ON plan_dossiers(owner_id, business_id, run_id);

CREATE TABLE IF NOT EXISTS project_pitches (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('marketing','sales','investor')),
 version INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('queued','running','ready','failed')),
 snapshot_revision INTEGER NOT NULL,input_hash TEXT NOT NULL,snapshot_json TEXT NOT NULL,instructions TEXT NOT NULL DEFAULT '',
 provider TEXT NOT NULL,model TEXT NOT NULL,response_json TEXT,pdf BLOB,page_count INTEGER,error TEXT,
 requests INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0,
 reserved_tokens INTEGER NOT NULL DEFAULT 0,token_limit INTEGER NOT NULL,lease_expires INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,kind,version),
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS pitches_active ON project_pitches(owner_id,business_id,kind) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS pitches_recent ON project_pitches(owner_id,business_id,created_at DESC);

CREATE TABLE IF NOT EXISTS pitch_model_requests (
 id TEXT PRIMARY KEY,pitch_id TEXT NOT NULL REFERENCES project_pitches(id) ON DELETE CASCADE,
 reserved_tokens INTEGER NOT NULL,actual_tokens INTEGER,settlement_token TEXT,created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "ai_communication_logs" (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  call_id TEXT,
  task_key TEXT,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'munito', 'tavily')),
  model TEXT,
  event TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  duration_ms INTEGER,
  http_status INTEGER,
  reservation_id TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  total_tokens INTEGER,
  endpoint TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  payload_json TEXT NOT NULL DEFAULT 'null',
  payload_truncated INTEGER NOT NULL DEFAULT 0 CHECK (payload_truncated IN (0, 1)),
  FOREIGN KEY (owner_id, business_id) REFERENCES businesses(owner_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ai_logs_owner_recent ON ai_communication_logs(owner_id, created_at DESC, sequence DESC);

CREATE INDEX IF NOT EXISTS ai_logs_business_recent ON ai_communication_logs(owner_id, business_id, created_at DESC, sequence DESC);

CREATE INDEX IF NOT EXISTS ai_logs_run_call ON ai_communication_logs(owner_id, run_id, call_id, sequence);
CREATE INDEX IF NOT EXISTS ai_logs_call_recent ON ai_communication_logs(owner_id, call_id, created_at DESC, sequence DESC);

CREATE TRIGGER IF NOT EXISTS ai_logs_run_guard BEFORE INSERT ON ai_communication_logs WHEN NOT EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=NEW.run_id AND r.owner_id=NEW.owner_id AND r.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=NEW.run_id AND p.owner_id=NEW.owner_id AND p.business_id=NEW.business_id) BEGIN SELECT RAISE(ABORT,'AI run not found'); END;
CREATE TRIGGER IF NOT EXISTS ai_logs_research_deleted AFTER DELETE ON pmf_runs BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;
CREATE TRIGGER IF NOT EXISTS ai_logs_pitch_deleted AFTER DELETE ON project_pitches BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;

CREATE TABLE IF NOT EXISTS marketing_campaigns (
 id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES pmf_runs(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,idea_id INTEGER NOT NULL,
 public_token TEXT NOT NULL UNIQUE,content_json TEXT NOT NULL,catalogue_json TEXT NOT NULL,
 published_at INTEGER,automation_enabled INTEGER NOT NULL DEFAULT 0,
 mutation_token TEXT NOT NULL DEFAULT '',last_sync_at INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(run_id,idea_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS marketing_posts (
 id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,platform TEXT NOT NULL CHECK(platform IN ('linkedin','facebook','instagram','x','tiktok','youtube')),
 content_json TEXT NOT NULL,media_json TEXT NOT NULL DEFAULT '[]',account_json TEXT NOT NULL DEFAULT '{}',
 scheduled_at INTEGER,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','publishing','submitted','published','failed','uncertain','cancelled')),
 remote_id TEXT,remote_url TEXT,last_error TEXT,claim_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,UNIQUE(campaign_id,ordinal)
);

CREATE INDEX IF NOT EXISTS marketing_posts_due ON marketing_posts(status,scheduled_at);

CREATE TABLE IF NOT EXISTS marketing_connections (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,secret_cipher TEXT NOT NULL,accounts_json TEXT NOT NULL,
 updated_at INTEGER NOT NULL,PRIMARY KEY(owner_id,business_id),
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS marketing_traffic (
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 day TEXT NOT NULL,source TEXT NOT NULL,requests INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(campaign_id,day,source)
);

CREATE TABLE IF NOT EXISTS marketing_leads (
 id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 name TEXT NOT NULL,email TEXT NOT NULL,message TEXT NOT NULL,source TEXT NOT NULL,created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS marketing_events (
 id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 post_id TEXT,event TEXT NOT NULL,details_json TEXT NOT NULL,created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS domain_connections (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,secret_cipher TEXT NOT NULL,account TEXT NOT NULL,sandbox INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS campaign_domains (
 campaign_id TEXT PRIMARY KEY REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 mode TEXT NOT NULL CHECK(mode IN ('existing','buy')),website_url TEXT,quotes_json TEXT NOT NULL DEFAULT '[]',budget_cents INTEGER NOT NULL DEFAULT 0,checked_at INTEGER
);

CREATE TABLE IF NOT EXISTS domain_orders (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,domain TEXT NOT NULL,
 campaign_id TEXT NOT NULL,account TEXT NOT NULL,sandbox INTEGER NOT NULL,cost_cents INTEGER NOT NULL,years INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','registered','sandbox','uncertain')),remote_id TEXT,
 renewal_off INTEGER NOT NULL DEFAULT 0,message TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(domain,sandbox)
);

CREATE TABLE IF NOT EXISTS starting_documents (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('business-plan','gtm')),filename TEXT NOT NULL,
 media_type TEXT NOT NULL,bytes BLOB NOT NULL,text_content TEXT NOT NULL,
 sha256 TEXT NOT NULL,page_count INTEGER,created_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS starting_documents_business ON starting_documents(owner_id,business_id,created_at);

CREATE TABLE IF NOT EXISTS sales_workspaces (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,source_token TEXT NOT NULL,
 candidates_json TEXT NOT NULL,legacy_output_json TEXT,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 revision INTEGER NOT NULL DEFAULT 1,mutation_token TEXT NOT NULL,finalized_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_active_business ON sales_workspaces(owner_id,business_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS sales_business_history ON sales_workspaces(owner_id,business_id,created_at DESC);
CREATE TABLE IF NOT EXISTS sales_opportunities (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,candidate_id INTEGER NOT NULL,
 name TEXT NOT NULL,company TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '',
 stage TEXT NOT NULL DEFAULT 'new' CHECK(stage IN ('new','qualified','proposal','negotiation','won','lost')),
 estimated_cents INTEGER NOT NULL DEFAULT 0 CHECK(estimated_cents>=0),follow_up TEXT NOT NULL DEFAULT '',expected_close TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',lost_reason TEXT NOT NULL DEFAULT '',source_lead_id TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(workspace_id,id),UNIQUE(workspace_id,source_lead_id)
);
CREATE INDEX IF NOT EXISTS sales_opportunity_pipeline ON sales_opportunities(workspace_id,stage,follow_up);
CREATE TABLE IF NOT EXISTS sales_quotes (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,opportunity_id TEXT NOT NULL,
 reference TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','accepted','rejected','cancelled')),
 items_json TEXT NOT NULL,total_cents INTEGER NOT NULL CHECK(total_cents>0),valid_until TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,accepted_at INTEGER,
 UNIQUE(workspace_id,id),UNIQUE(workspace_id,reference),
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_one_accepted_quote ON sales_quotes(workspace_id,opportunity_id) WHERE status='accepted';
CREATE TABLE IF NOT EXISTS sales_receipts (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,quote_id TEXT NOT NULL,
 reference TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),received_on TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'recorded' CHECK(status IN ('recorded','voided')),void_reason TEXT,created_at INTEGER NOT NULL,voided_at INTEGER,
 FOREIGN KEY(workspace_id,quote_id) REFERENCES sales_quotes(workspace_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_receipt_reference ON sales_receipts(workspace_id,reference) WHERE status='recorded';
CREATE TABLE IF NOT EXISTS sales_activities (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,opportunity_id TEXT,
 event TEXT NOT NULL,details_json TEXT NOT NULL DEFAULT '{}',created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sales_activity_recent ON sales_activities(workspace_id,created_at DESC);

CREATE TABLE IF NOT EXISTS sales_automation_settings (
 workspace_id TEXT PRIMARY KEY REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_ai_jobs (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,opportunity_id TEXT NOT NULL,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','running','ready','failed','cancelled')),
 automatic INTEGER NOT NULL DEFAULT 0 CHECK(automatic IN (0,1)),input_hash TEXT NOT NULL,snapshot_json TEXT NOT NULL,
 provider TEXT NOT NULL,model TEXT NOT NULL,response_json TEXT,quote_id TEXT REFERENCES sales_quotes(id) ON DELETE SET NULL,error TEXT,retry_at INTEGER,
 requests INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0,
 reserved_tokens INTEGER NOT NULL DEFAULT 0,token_limit INTEGER NOT NULL,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(workspace_id,opportunity_id,version),
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_ai_pending ON sales_ai_jobs(workspace_id,opportunity_id) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS sales_ai_queue ON sales_ai_jobs(status,retry_at,created_at);
CREATE TABLE IF NOT EXISTS sales_ai_requests (
 id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES sales_ai_jobs(id) ON DELETE CASCADE,
 reserved_tokens INTEGER NOT NULL,actual_tokens INTEGER,settlement_token TEXT,created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_followups (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 opportunity_id TEXT NOT NULL,job_id TEXT NOT NULL REFERENCES sales_ai_jobs(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,day_offset INTEGER NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','handled','dismissed')),
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(job_id,ordinal),FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sales_followups_opportunity ON sales_followups(workspace_id,opportunity_id,created_at);
DROP TRIGGER IF EXISTS ai_logs_run_guard;
CREATE TRIGGER ai_logs_run_guard BEFORE INSERT ON ai_communication_logs WHEN NOT EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=NEW.run_id AND r.owner_id=NEW.owner_id AND r.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=NEW.run_id AND p.owner_id=NEW.owner_id AND p.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM sales_ai_jobs s WHERE s.id=NEW.run_id AND s.owner_id=NEW.owner_id AND s.business_id=NEW.business_id) BEGIN SELECT RAISE(ABORT,'AI run not found'); END;
CREATE TRIGGER IF NOT EXISTS ai_logs_sales_deleted AFTER DELETE ON sales_ai_jobs BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;

CREATE TABLE IF NOT EXISTS sales_email_settings (
 workspace_id TEXT PRIMARY KEY REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),signature TEXT NOT NULL DEFAULT '',
 daily_limit INTEGER NOT NULL DEFAULT 25 CHECK(daily_limit BETWEEN 1 AND 1000),first_delay_minutes INTEGER NOT NULL DEFAULT 5 CHECK(first_delay_minutes BETWEEN 0 AND 1440),updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_email_sequences (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES sales_workspaces(id) ON DELETE CASCADE,
 opportunity_id TEXT NOT NULL,job_id TEXT NOT NULL REFERENCES sales_ai_jobs(id) ON DELETE CASCADE,
 recipient TEXT NOT NULL,reply_token TEXT NOT NULL UNIQUE,unsubscribe_token TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','stopped','complete')),stop_reason TEXT,
 input_hash TEXT NOT NULL,connector_hash TEXT NOT NULL,first_sent_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sales_email_outbox (
 id TEXT PRIMARY KEY,sequence_id TEXT NOT NULL REFERENCES sales_email_sequences(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,day_offset INTEGER NOT NULL,payload_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','sending','accepted','delivered','bounced','complained','failed','uncertain','cancelled')),
 due_at INTEGER,attempts INTEGER NOT NULL DEFAULT 0,first_attempt_at INTEGER,provider_id TEXT UNIQUE,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,
 accepted_at INTEGER,delivered_at INTEGER,last_error TEXT,uncertain_since INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(sequence_id,ordinal)
);
CREATE INDEX IF NOT EXISTS sales_email_due ON sales_email_outbox(status,due_at);
CREATE TABLE IF NOT EXISTS sales_email_attempts (
 id TEXT PRIMARY KEY,outbox_id TEXT NOT NULL REFERENCES sales_email_outbox(id) ON DELETE CASCADE,
 outcome TEXT NOT NULL DEFAULT 'pending',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_email_suppressions (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,email TEXT NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,email),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sales_email_events (
 id TEXT PRIMARY KEY,sequence_id TEXT REFERENCES sales_email_sequences(id) ON DELETE CASCADE,
 outbox_id TEXT REFERENCES sales_email_outbox(id) ON DELETE CASCADE,
 provider_id TEXT,reply_token TEXT,outbox_tag TEXT,event TEXT NOT NULL,applied INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sales_email_event_lookup ON sales_email_events(applied,provider_id);

CREATE UNIQUE INDEX IF NOT EXISTS sales_email_active_sequence ON sales_email_sequences(workspace_id,opportunity_id) WHERE status='active';


CREATE TABLE IF NOT EXISTS public_form_limits (
 bucket TEXT PRIMARY KEY,window INTEGER NOT NULL,attempts INTEGER NOT NULL,ceiling INTEGER NOT NULL,expires_at INTEGER NOT NULL,
 CONSTRAINT public_form_capacity CHECK(attempts<=ceiling)
);
CREATE INDEX IF NOT EXISTS public_form_expiry ON public_form_limits(expires_at);
CREATE TABLE IF NOT EXISTS marketing_visitors (
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 day TEXT NOT NULL,visitor_hash TEXT NOT NULL,source TEXT NOT NULL,
 PRIMARY KEY(campaign_id,day,visitor_hash)
);
CREATE TABLE IF NOT EXISTS marketing_lead_reviews (
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 email TEXT NOT NULL,qualified INTEGER NOT NULL CHECK(qualified IN (0,1)),reviewed_at INTEGER NOT NULL,
 PRIMARY KEY(campaign_id,email)
);
CREATE TABLE IF NOT EXISTS sales_email_approvals (
 sequence_id TEXT PRIMARY KEY REFERENCES sales_email_sequences(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL,recipient TEXT NOT NULL,input_hash TEXT NOT NULL,connector_hash TEXT NOT NULL,
 payload_hash TEXT NOT NULL,approved_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS website_contexts (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,website_url TEXT NOT NULL,snapshot_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,website_url),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS marketing_media_jobs (
 id TEXT PRIMARY KEY,post_id TEXT NOT NULL REFERENCES marketing_posts(id) ON DELETE CASCADE,
 campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('image','video')),version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','running','ready','approved','rejected','failed','uncertain','cancelled')),
 input_json TEXT NOT NULL,input_hash TEXT NOT NULL,connection_hash TEXT NOT NULL,content_hash TEXT NOT NULL,
 media_id TEXT,media_url TEXT,error TEXT,approved_hash TEXT,approved_at INTEGER,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(post_id,version)
);
CREATE UNIQUE INDEX IF NOT EXISTS marketing_media_active_post ON marketing_media_jobs(post_id) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS marketing_media_due ON marketing_media_jobs(status,created_at);

CREATE TRIGGER IF NOT EXISTS inactive_company_no_new_projects
BEFORE INSERT ON businesses
WHEN EXISTS(SELECT 1 FROM companies WHERE id=NEW.owner_id AND active=0)
BEGIN
  SELECT RAISE(ABORT,'company_inactive');
END;

CREATE TRIGGER IF NOT EXISTS inactive_company_projects_stay_archived
BEFORE UPDATE OF record_json ON businesses
WHEN COALESCE(json_extract(NEW.record_json,'$.archivedAt'),0)=0
AND EXISTS(SELECT 1 FROM companies WHERE id=NEW.owner_id AND active=0)
BEGIN
  SELECT RAISE(ABORT,'company_inactive');
END;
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
CREATE INDEX IF NOT EXISTS project_pilot_recent ON project_pilot_events(owner_id,business_id,created_at);

CREATE TABLE IF NOT EXISTS project_stage_events (
  owner_id TEXT NOT NULL, business_id TEXT NOT NULL, id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK(stage BETWEEN 1 AND 4),
  kind TEXT NOT NULL CHECK(kind IN ('started','paused','prepared','completed')),
  recorded_at INTEGER NOT NULL,
  PRIMARY KEY(owner_id,business_id,id),
  FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_stage_timeline ON project_stage_events(owner_id,business_id,stage,recorded_at);

CREATE TABLE IF NOT EXISTS project_limits (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 request_limit INTEGER CHECK(request_limit BETWEEN 1 AND 10000000),
 token_limit INTEGER CHECK(token_limit BETWEEN 1 AND 10000000000),
 media_limit INTEGER CHECK(media_limit BETWEEN 1 AND 100000),
 revision INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,actor_id TEXT,
 PRIMARY KEY(owner_id,business_id),
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_price_rates (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('openai','gemini','munito')),
 model TEXT NOT NULL,input_usd_per_million REAL NOT NULL CHECK(input_usd_per_million>=0),
 output_usd_per_million REAL NOT NULL CHECK(output_usd_per_million>=0),
 source TEXT NOT NULL,as_of TEXT NOT NULL,created_at INTEGER NOT NULL,actor_id TEXT,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_price_latest ON project_price_rates(owner_id,business_id,provider,model,created_at DESC);

CREATE INDEX IF NOT EXISTS pmf_project_usage ON pmf_runs(owner_id,business_id);
CREATE INDEX IF NOT EXISTS sales_project_usage ON sales_ai_jobs(owner_id,business_id);

CREATE TABLE IF NOT EXISTS comparative_pilots (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,name TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,mutation_token TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,actor_id TEXT,
 FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS comparative_pilots_project ON comparative_pilots(owner_id,business_id,created_at);
CREATE TABLE IF NOT EXISTS comparative_cases (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 case_key TEXT NOT NULL,title TEXT NOT NULL,current_version INTEGER NOT NULL DEFAULT 1,UNIQUE(pilot_id,case_key)
);
CREATE TABLE IF NOT EXISTS comparative_briefs (
 case_id TEXT NOT NULL REFERENCES comparative_cases(id) ON DELETE CASCADE,version INTEGER NOT NULL,
 brief TEXT NOT NULL,sharing_allowed INTEGER NOT NULL DEFAULT 0 CHECK(sharing_allowed IN(0,1)),created_at INTEGER NOT NULL,actor_id TEXT,
 PRIMARY KEY(case_id,version)
);
CREATE TABLE IF NOT EXISTS comparative_tools (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 name TEXT NOT NULL,version TEXT NOT NULL,alias TEXT NOT NULL,created_at INTEGER NOT NULL,actor_id TEXT,
 UNIQUE(pilot_id,name,version),UNIQUE(pilot_id,alias)
);
CREATE TABLE IF NOT EXISTS comparative_entries (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 case_id TEXT NOT NULL,case_version INTEGER NOT NULL,tool_id TEXT NOT NULL REFERENCES comparative_tools(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,output_text TEXT NOT NULL,output_hash TEXT NOT NULL,source_notes TEXT NOT NULL,
 provenance TEXT NOT NULL CHECK(provenance IN('real_provider','controlled_test','manual_copy')),
 produced_on TEXT NOT NULL,active_minutes INTEGER,elapsed_minutes INTEGER,cost_cents INTEGER,cost_currency TEXT,
 cost_kind TEXT NOT NULL CHECK(cost_kind IN('unknown','estimate','invoice')),cost_source TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,actor_id TEXT,
 FOREIGN KEY(case_id,case_version) REFERENCES comparative_briefs(case_id,version) ON DELETE CASCADE,
 UNIQUE(case_id,case_version,tool_id,version)
);
CREATE INDEX IF NOT EXISTS comparative_entries_pilot ON comparative_entries(pilot_id,case_id,case_version,tool_id,version);
CREATE TABLE IF NOT EXISTS comparative_reviews (
 id TEXT PRIMARY KEY,entry_id TEXT NOT NULL REFERENCES comparative_entries(id) ON DELETE CASCADE,
 actor_id TEXT NOT NULL,version INTEGER NOT NULL,ratings_json TEXT NOT NULL,
 review_mode TEXT NOT NULL CHECK(review_mode IN('blind','open')),active_minutes INTEGER,created_at INTEGER NOT NULL,
 UNIQUE(entry_id,actor_id,version)
);
CREATE TABLE IF NOT EXISTS comparative_reports (
 id TEXT PRIMARY KEY,pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,pilot_revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,created_at INTEGER NOT NULL,actor_id TEXT,
 UNIQUE(pilot_id,version)
);
CREATE TABLE IF NOT EXISTS comparative_mutations (
 pilot_id TEXT NOT NULL REFERENCES comparative_pilots(id) ON DELETE CASCADE,id TEXT NOT NULL,
 payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(pilot_id,id)
);

CREATE TABLE IF NOT EXISTS project_knowledge (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_theses (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,version INTEGER NOT NULL,data_json TEXT NOT NULL,change_reason TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,version),FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_evidence (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('public_source','founder_record','calculation','model_output','experiment_record')),
 title TEXT NOT NULL,url TEXT NOT NULL,excerpt TEXT NOT NULL,observed_on TEXT NOT NULL,limitations TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_claims (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_claim_versions (
 claim_id TEXT NOT NULL REFERENCES project_claims(id) ON DELETE CASCADE,version INTEGER NOT NULL,thesis_id TEXT NOT NULL REFERENCES project_theses(id),
 kind TEXT NOT NULL CHECK(kind IN ('sourced_statement','calculation','founder_input','model_estimate','experiment_result')),
 statement TEXT NOT NULL,rationale TEXT NOT NULL,risks TEXT NOT NULL,decision_notes TEXT NOT NULL,output_refs_json TEXT NOT NULL,change_reason TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(claim_id,version)
);
CREATE TABLE IF NOT EXISTS project_claim_evidence (
 claim_id TEXT NOT NULL,claim_version INTEGER NOT NULL,evidence_id TEXT NOT NULL REFERENCES project_evidence(id),
 relation TEXT NOT NULL CHECK(relation IN ('supports','opposes','context')),reason TEXT NOT NULL,
 PRIMARY KEY(claim_id,claim_version,evidence_id),FOREIGN KEY(claim_id,claim_version) REFERENCES project_claim_versions(claim_id,version) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_knowledge_requests (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,id TEXT NOT NULL,payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_evidence_lookup ON project_evidence(owner_id,business_id,created_at);
CREATE INDEX IF NOT EXISTS project_claim_lookup ON project_claims(owner_id,business_id);
CREATE INDEX IF NOT EXISTS project_claim_thesis ON project_claim_versions(thesis_id);

CREATE TABLE IF NOT EXISTS project_evidence_details (
 evidence_id TEXT PRIMARY KEY REFERENCES project_evidence(id) ON DELETE CASCADE,
 source_type TEXT NOT NULL DEFAULT 'unknown',publication_year INTEGER,region TEXT NOT NULL DEFAULT '',unit TEXT NOT NULL DEFAULT '',source_ref_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS project_evidence_reviews (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,evidence_id TEXT NOT NULL REFERENCES project_evidence(id) ON DELETE CASCADE,
 claim_id TEXT NOT NULL,claim_version INTEGER NOT NULL,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('supports','opposes','insufficient','unavailable')),reason TEXT NOT NULL,quotation TEXT NOT NULL,
 quotation_origin TEXT NOT NULL CHECK(quotation_origin IN ('recorded_excerpt','fetched_snapshot','manual_reference')),fetch_id TEXT,
 metadata_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(evidence_id,claim_id,claim_version,version),FOREIGN KEY(claim_id,claim_version) REFERENCES project_claim_versions(claim_id,version) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_evidence_fetches (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,evidence_id TEXT NOT NULL REFERENCES project_evidence(id) ON DELETE CASCADE,
 status TEXT NOT NULL CHECK(status IN ('pending','ready','unavailable')),original_url TEXT NOT NULL,final_url TEXT NOT NULL DEFAULT '',
 text_content TEXT NOT NULL DEFAULT '',content_hash TEXT NOT NULL DEFAULT '',started_at INTEGER NOT NULL,captured_at INTEGER,actor_id TEXT NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS evidence_review_lookup ON project_evidence_reviews(owner_id,business_id,evidence_id,claim_id,claim_version,version);
CREATE INDEX IF NOT EXISTS evidence_fetch_lookup ON project_evidence_fetches(owner_id,business_id,evidence_id,started_at);

CREATE TABLE IF NOT EXISTS crm_workspaces (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '',settings_json TEXT NOT NULL DEFAULT '{}',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_records (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('account','contact','task','comment','template','post','subscriber','campaign')),
 private_user_id TEXT NOT NULL DEFAULT '',claimed_by TEXT NOT NULL DEFAULT '',account_id TEXT,contact_id TEXT,parent_id TEXT,
 data_json TEXT NOT NULL,dedupe_key TEXT NOT NULL DEFAULT '',archived_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,actor_id TEXT NOT NULL,
 UNIQUE(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,business_id,account_id) REFERENCES crm_records(owner_id,business_id,id),
 FOREIGN KEY(owner_id,business_id,contact_id) REFERENCES crm_records(owner_id,business_id,id),
 FOREIGN KEY(owner_id,business_id,parent_id) REFERENCES crm_records(owner_id,business_id,id)
);

CREATE INDEX IF NOT EXISTS crm_record_scope ON crm_records(owner_id,business_id,kind,private_user_id,archived_at);

CREATE UNIQUE INDEX IF NOT EXISTS crm_record_identity ON crm_records(owner_id,business_id,kind,private_user_id,dedupe_key) WHERE dedupe_key!='';

CREATE TABLE IF NOT EXISTS crm_events (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,record_id TEXT,private_user_id TEXT NOT NULL DEFAULT '',event TEXT NOT NULL,details_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS crm_event_scope ON crm_events(owner_id,business_id,private_user_id,created_at);

CREATE TABLE IF NOT EXISTS crm_requests (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,id TEXT NOT NULL,payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_intros (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,account_id TEXT NOT NULL,contact_id TEXT NOT NULL,requester_id TEXT NOT NULL,introducer_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','accepted','completed','declined')),note TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,contact_id,requester_id,introducer_id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_imports (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,actor_id TEXT NOT NULL,source_name TEXT NOT NULL,source_hash TEXT NOT NULL,normalized_json TEXT NOT NULL,preview_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'preview' CHECK(status IN ('preview','committed')),created_at INTEGER NOT NULL,committed_at INTEGER,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_external_links (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,source_name TEXT NOT NULL,entity_kind TEXT NOT NULL,external_id TEXT NOT NULL,record_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,business_id,source_name,entity_kind,external_id),FOREIGN KEY(owner_id,business_id,record_id) REFERENCES crm_records(owner_id,business_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_sales_links (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,contact_id TEXT NOT NULL,workspace_id TEXT NOT NULL,opportunity_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,business_id,contact_id,workspace_id),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES sales_opportunities(workspace_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_materials (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,filename TEXT NOT NULL,media_type TEXT NOT NULL,bytes BLOB,text_content TEXT NOT NULL,sha256 TEXT NOT NULL,source_ref_json TEXT NOT NULL DEFAULT '{}',
 created_at INTEGER NOT NULL,actor_id TEXT NOT NULL,FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_ai_jobs (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,actor_id TEXT NOT NULL,private_user_id TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','running','ready','failed','cancelled')),snapshot_json TEXT NOT NULL,response_json TEXT,error TEXT,
 provider TEXT NOT NULL,model TEXT NOT NULL,requests INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0,reserved_tokens INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT NOT NULL DEFAULT '',lease_expires INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_ai_requests (
 id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES crm_ai_jobs(id) ON DELETE CASCADE,reserved_tokens INTEGER NOT NULL,actual_tokens INTEGER,settlement_token TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS crm_ai_scope ON crm_ai_jobs(owner_id,business_id,private_user_id,status);

CREATE TABLE IF NOT EXISTS crm_connections (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,provider TEXT NOT NULL CHECK(provider IN ('apollo','hunter')),secret_cipher TEXT NOT NULL,config_json TEXT NOT NULL DEFAULT '{}',updated_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,provider),FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_enrichments (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,contact_id TEXT NOT NULL,actor_id TEXT NOT NULL,private_user_id TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','ready','no_match','failed','unknown')),result_json TEXT NOT NULL DEFAULT '{}',source_hash TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 FOREIGN KEY(owner_id,business_id) REFERENCES crm_workspaces(owner_id,business_id) ON DELETE CASCADE
);

DROP TRIGGER IF EXISTS ai_logs_run_guard;

CREATE TRIGGER ai_logs_run_guard BEFORE INSERT ON ai_communication_logs WHEN NOT EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=NEW.run_id AND r.owner_id=NEW.owner_id AND r.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=NEW.run_id AND p.owner_id=NEW.owner_id AND p.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM sales_ai_jobs s WHERE s.id=NEW.run_id AND s.owner_id=NEW.owner_id AND s.business_id=NEW.business_id) AND NOT EXISTS(SELECT 1 FROM crm_ai_jobs c WHERE c.id=NEW.run_id AND c.owner_id=NEW.owner_id AND c.business_id=NEW.business_id) BEGIN SELECT RAISE(ABORT,'AI run not found'); END;

CREATE TRIGGER IF NOT EXISTS ai_logs_crm_deleted AFTER DELETE ON crm_ai_jobs BEGIN DELETE FROM ai_communication_logs WHERE run_id=OLD.id AND owner_id=OLD.owner_id AND business_id=OLD.business_id; END;

CREATE INDEX IF NOT EXISTS crm_ai_due ON crm_ai_jobs(status,created_at);

CREATE INDEX IF NOT EXISTS crm_enrichment_scope ON crm_enrichments(owner_id,business_id,created_at,provider);

CREATE TABLE IF NOT EXISTS project_decisions (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 UNIQUE(owner_id,business_id,id),
 FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_decision_versions (
 decision_id TEXT NOT NULL REFERENCES project_decisions(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version>0),thesis_id TEXT NOT NULL REFERENCES project_theses(id),
 status TEXT NOT NULL CHECK(status IN ('proposed','decided','withdrawn')),
 data_json TEXT NOT NULL,snapshot_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(decision_id,version)
);

CREATE INDEX IF NOT EXISTS project_decision_scope ON project_decisions(owner_id,business_id);

CREATE TABLE IF NOT EXISTS market_experiments (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,
 UNIQUE(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id) REFERENCES project_knowledge(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS market_experiment_versions (
 experiment_id TEXT NOT NULL REFERENCES market_experiments(id) ON DELETE CASCADE,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('draft','active','paused','completed','cancelled')),
 data_json TEXT NOT NULL,context_json TEXT NOT NULL,started_at INTEGER,ended_at INTEGER,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(experiment_id,version)
);

CREATE TABLE IF NOT EXISTS market_source_links (
 id TEXT PRIMARY KEY,experiment_id TEXT NOT NULL REFERENCES market_experiments(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('campaign','lead','opportunity')),source_id TEXT NOT NULL,context_json TEXT NOT NULL,
 excluded_at INTEGER,exclude_reason TEXT,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(experiment_id,kind,source_id)
);

CREATE TABLE IF NOT EXISTS market_interviews (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,experiment_id TEXT NOT NULL,
 private_user_id TEXT NOT NULL DEFAULT '',contact_id TEXT,
 UNIQUE(owner_id,business_id,id),FOREIGN KEY(owner_id,business_id,experiment_id) REFERENCES market_experiments(owner_id,business_id,id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,business_id,contact_id) REFERENCES crm_records(owner_id,business_id,id)
);

CREATE TABLE IF NOT EXISTS market_interview_versions (
 interview_id TEXT NOT NULL REFERENCES market_interviews(id) ON DELETE CASCADE,version INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('planned','completed','cancelled')),data_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(interview_id,version)
);

CREATE TABLE IF NOT EXISTS market_interview_publications (
 id TEXT PRIMARY KEY,interview_id TEXT NOT NULL REFERENCES market_interviews(id) ON DELETE CASCADE,interview_version INTEGER NOT NULL,
 evidence_id TEXT NOT NULL REFERENCES project_evidence(id),data_json TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(interview_id,interview_version)
);

CREATE TABLE IF NOT EXISTS market_observations (
 id TEXT PRIMARY KEY,experiment_id TEXT NOT NULL REFERENCES market_experiments(id) ON DELETE CASCADE,
 value INTEGER NOT NULL CHECK(value>=0),observed_on TEXT NOT NULL,note TEXT NOT NULL,evidence_id TEXT,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS market_conclusions (
 id TEXT PRIMARY KEY,experiment_id TEXT NOT NULL UNIQUE REFERENCES market_experiments(id) ON DELETE CASCADE,
 tested_version INTEGER NOT NULL,outcome TEXT NOT NULL CHECK(outcome IN ('continue','pivot','stop','inconclusive')),
 result_json TEXT NOT NULL,decision_id TEXT NOT NULL REFERENCES project_decisions(id),evidence_id TEXT NOT NULL REFERENCES project_evidence(id),
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS market_experiment_scope ON market_experiments(owner_id,business_id);

CREATE INDEX IF NOT EXISTS market_interview_scope ON market_interviews(owner_id,business_id,experiment_id,private_user_id);

CREATE TABLE IF NOT EXISTS project_finance (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 200),mutation_token TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_finance_versions (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 200),
 request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,data_json TEXT NOT NULL,result_json TEXT NOT NULL,context_json TEXT NOT NULL,
 change_reason TEXT NOT NULL,actor_id TEXT NOT NULL,saved_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,business_id,version),UNIQUE(owner_id,business_id,request_id),
 FOREIGN KEY(owner_id,business_id) REFERENCES project_finance(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS forge_projects (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,business_id),FOREIGN KEY(owner_id,business_id) REFERENCES businesses(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS forge_blueprints (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,version INTEGER NOT NULL,data_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(owner_id,business_id,version),FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS forge_partners (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,name TEXT NOT NULL,company TEXT NOT NULL,email TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS forge_pilots (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,business_id TEXT NOT NULL,blueprint_id TEXT NOT NULL REFERENCES forge_blueprints(id),status TEXT NOT NULL,data_json TEXT NOT NULL,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS forge_events (
 owner_id TEXT NOT NULL,business_id TEXT NOT NULL,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,kind TEXT NOT NULL,pilot_id TEXT,result_json TEXT NOT NULL,snapshot_json TEXT NOT NULL,
 actor_id TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner_id,business_id,request_id),FOREIGN KEY(owner_id,business_id) REFERENCES forge_projects(owner_id,business_id) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS forge_video_reviews (
 post_id TEXT PRIMARY KEY REFERENCES marketing_posts(id) ON DELETE CASCADE,content_hash TEXT NOT NULL,actor_id TEXT NOT NULL,approved_at INTEGER NOT NULL
);
