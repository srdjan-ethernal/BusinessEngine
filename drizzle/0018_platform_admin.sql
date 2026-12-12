ALTER TABLE companies ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1));
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS users_keep_last_platform_admin
BEFORE UPDATE OF active,is_platform_admin ON users
WHEN OLD.active=1 AND OLD.is_platform_admin=1 AND (NEW.active=0 OR NEW.is_platform_admin=0)
AND NOT EXISTS(SELECT 1 FROM users WHERE id!=OLD.id AND active=1 AND is_platform_admin=1)
BEGIN
  SELECT RAISE(ABORT,'last_platform_admin');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inactive_company_no_new_projects
BEFORE INSERT ON businesses
WHEN EXISTS(SELECT 1 FROM companies WHERE id=NEW.owner_id AND active=0)
BEGIN
  SELECT RAISE(ABORT,'company_inactive');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inactive_company_projects_stay_archived
BEFORE UPDATE OF record_json ON businesses
WHEN COALESCE(json_extract(NEW.record_json,'$.archivedAt'),0)=0
AND EXISTS(SELECT 1 FROM companies WHERE id=NEW.owner_id AND active=0)
BEGIN
  SELECT RAISE(ABORT,'company_inactive');
END;
