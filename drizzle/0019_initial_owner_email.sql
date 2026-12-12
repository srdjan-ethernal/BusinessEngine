CREATE TABLE IF NOT EXISTS app_data_migrations (
  id TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);
--> statement-breakpoint
-- Correct only the originally seeded owner, once. Never merge accounts or
-- overwrite an already registered target address, password or membership.
DELETE FROM user_sessions
WHERE NOT EXISTS(SELECT 1 FROM app_data_migrations WHERE id='initial_owner_email_v1')
AND NOT EXISTS(SELECT 1 FROM users WHERE email='srdjan@ethernal.tech')
AND user_id IN (
  SELECT u.id FROM users u WHERE u.email='srdjan@ethernat.tech' AND u.is_platform_admin=1
  AND EXISTS(SELECT 1 FROM company_memberships m WHERE m.user_id=u.id AND m.company_id IN ('hetzner-owner','local-owner') AND m.role='owner')
);
--> statement-breakpoint
UPDATE users SET email='srdjan@ethernal.tech'
WHERE email='srdjan@ethernat.tech' AND is_platform_admin=1
AND EXISTS(SELECT 1 FROM company_memberships m WHERE m.user_id=users.id AND m.company_id IN ('hetzner-owner','local-owner') AND m.role='owner')
AND NOT EXISTS(SELECT 1 FROM app_data_migrations WHERE id='initial_owner_email_v1')
AND NOT EXISTS(SELECT 1 FROM users WHERE email='srdjan@ethernal.tech');
--> statement-breakpoint
INSERT OR IGNORE INTO app_data_migrations(id,applied_at)
VALUES ('initial_owner_email_v1',CAST(strftime('%s','now') AS INTEGER)*1000);
