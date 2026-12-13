# Company workspaces and accounts

The sign-in address is **srdjan@ethernal.tech**. Earlier versions seeded the typo `srdjan@ethernat.tech`. Update `0019_initial_owner_email` corrects the original owner account once, retaining its user ID, password hash, memberships and projects and revoking its old sessions. It never merges accounts or overwrites a corrected address that already belongs to another account. Subsequent deliberate email edits are preserved. This update does not set or reset any password.

`npm start` and the default Hetzner server use email/password sign-in. The first startup creates company **Ethernal**, user **srdjan@ethernal.tech** (Srdjan), and an owner membership. The initial password is supplied privately during deployment, or through `BUSINESS_ENGINE_INITIAL_PASSWORD` / `BUSINESS_ENGINE_INITIAL_PASSWORD_FILE` for a local server. It is never included in the repository. Passwords are stored as salted scrypt hashes; session cookies contain random tokens whose hashes are stored in the database. Initial credentials are applied only when no users exist and do not reset passwords on updates.

The additive `0017_saas_accounts` migration creates `companies`, `users`, `company_memberships`, `user_sessions` and `auth_rate_limits`. Node applies the same schema automatically. Existing `owner_id` columns now identify the active company. Ethernal reuses `hetzner-owner` on Hetzner (`local-owner` for the local edition), preserving existing projects, checkpoints, reports, public URLs and saved integration keys without copying or restarting them. Other historical owner IDs are registered as separate imported companies without automatically granting access to their data.

Open **Company & team** under the company selector to add members and change your password. The initial user is also a platform administrator and can create additional companies. Creation grants that user an owner membership in the new, empty company. Company owners and administrators can add accounts to their company; adding an existing email never changes that account's password. Members can use projects in their company but cannot add users or create companies. No invitations or other emails are sent by account management.

The server derives company access exclusively from a valid session and membership. Caller-supplied owner IDs are ignored. The browser sends the expected company/account scope with API requests; a stale tab cannot mutate a different workspace after sign-in or a company switch. Browser storage is scoped by company and user. SaaS boot does not import browser demo data into an empty company. Public forms and unsubscribe links retain their existing bounded, token-based public routes.

Cookies are HttpOnly, SameSite=Lax, Secure on HTTPS, with a seven-day absolute lifetime. Sign-out revokes the session; changing the password revokes other sessions. Persistent per-email and per-address login limits apply across server restarts. Account writes require the canonical same-site Origin. This version is for the requested internal test setup; there is no public registration, billing, subscription management, account recovery or SSO in this version. AI provider settings remain shared server configuration; company Postiz, registrar and sales credentials retain their existing company scope.

For an update from the old Basic-auth version, download the new deployment script before running it, so the HTTPS check uses the new sign-in flow:

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh
```

On the first SaaS installation or upgrade, the script asks for the initial account password without echoing it. It stores the value in `/etc/businessengine/initial-password`, readable only by the container user, and mounts it read-only. Later deployments reuse the file without resetting any database password. For a non-interactive first update, prepare that private file on the server before running the installer.

The old Basic authorizer remains available only by explicitly setting `BUSINESS_ENGINE_AUTH_MODE=legacy-basic` when starting the server directly. It is retained for rollback compatibility, not used by the SaaS interface.

## Public product pages

`/demo/` is a public interactive browser demo with three sample businesses, accessible through **Try demo** without sign-in. The demo uses simulated stages, a separate browser cache and a runtime with no API or company identity, even for signed-in visitors. It cannot import browser samples into a company, read private projects or start provider calls. `/demo` redirects to `/demo/`; only explicitly listed demo frontend assets are public under that prefix.

On the SaaS server, `/` is the public product landing page. `/marketing.html` remains an alias, and Log in buttons point to `https://5.222.85.53/login`. Successful sign-in opens `/app` (or `/admin` when the platform administrator's selected company is inactive). The workspace stays protected at `/app`; `/index.html` remains a protected compatibility URL. `/app/` redirects to `/app` so relative asset URLs resolve correctly. Company and admin links back to My businesses also use `/app`.

The root landing page, marketing page, investment page and their shared `project-pages.css` stylesheet are public static brochure assets. The workspace, runtime configuration, company/admin screens and account/project APIs still require authentication. The same landing content is published through GitHub Pages; the GitHub Pages root remains the separate browser demo. The explicit legacy Basic-auth mode retains its earlier protected root workspace for rollback compatibility.

## Platform administration

Platform administrators open **Administration** in the sidebar or `/admin`. The initial Srdjan account has this role. **Companies** lists every company with its status, member count and project count. **Users** lists all accounts, their platform role and company memberships. Both lists support search and active/inactive filters. Add and edit forms save directly to the database. User editing includes name, email, an optional new password, active status, platform administrator access, and company membership roles. No password or session hashes are returned in list responses. Existing password values are never shown or prefilled.

Each user row also has **Reset password**. This opens a separate form for the new password and its confirmation. Saving updates only the password and revokes all existing sessions; it does not change company memberships, account status or roles. Resetting your own password returns you to sign-in and notifies other open tabs of the session change. Password fields are cleared when the dialog closes. No email is sent; the administrator shares the new password privately. Inactive accounts remain inactive after a reset.

Deactivating a user revokes all their sessions and blocks sign-in; their memberships and company projects remain saved. Email, password and platform-role changes also revoke that user's sessions. Removing a membership revokes access to that company. A platform administrator cannot deactivate their own account or remove their own platform access, and a database constraint preserves at least one active platform administrator.

Deactivating a company atomically archives its projects, pauses research, disables marketing and sales automation, and fences queued work. Ordinary members' company sessions are revoked, and new company access is blocked. Existing public enquiry pages become unavailable through the existing archive rules. Platform administrators retain access to `/admin`, even if their only company is inactive, so they can reactivate it. Reactivation restores company access; projects remain archived and must be restored and resumed manually. Already submitted external provider operations are not recalled.

The additive `0018_platform_admin` migration adds company active status and database guards. Node upgrades existing company rows with `active=1` automatically. Existing users, memberships, credentials and project outputs are preserved. API routes under `/api/admin/` require a live platform administrator session, same-origin writes and the browser's expected account/company scope. Company owner or administrator roles alone do not grant platform administration.
