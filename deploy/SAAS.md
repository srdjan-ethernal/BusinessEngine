# Company workspaces and accounts

`npm start` and the default Hetzner server use email/password sign-in. The first startup creates company **Ethernal**, user **srdjan@ethernat.tech** (Srdjan), and an owner membership. The initial password is supplied privately during deployment, or through `BUSINESS_ENGINE_INITIAL_PASSWORD` / `BUSINESS_ENGINE_INITIAL_PASSWORD_FILE` for a local server. It is never included in the repository. Passwords are stored as salted scrypt hashes; session cookies contain random tokens whose hashes are stored in the database. Initial credentials are applied only when no users exist and do not reset passwords on updates.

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
