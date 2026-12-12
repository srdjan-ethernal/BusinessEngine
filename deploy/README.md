# Deploy BusinessEngine on Hetzner

The script installs or updates the application from `srdjan-ethernal/BusinessEngine`, branch `main`, on an Ubuntu or Debian server. It runs Node.js 24 and SQLite in Docker Compose with company workspaces and email/password sign-in. See [companies and accounts](SAAS.md). Hetzner does not use the ChatGPT sign-in from the Sites edition.

## First installation

Connect to your server with SSH. Download the script, inspect it if desired, then run it:

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh --install-docker
```

`--install-docker` installs missing Docker packages from Docker's official signed apt repository. An existing Docker installation must include Compose v2.20 or later. If `curl` or `git` is missing, install it with the operating system package manager. The script does not change SSH or firewall rules.

Without `--domain` or `--ip`, the application is available only through an SSH tunnel. On your own computer, keep this command running:

```sh
ssh -L 4173:127.0.0.1:4173 YOUR_USER@YOUR_SERVER_IP
```

Open `http://localhost:4173`. Keep the local tunnel port at 4173 to match the application's Host checks.

On the first SaaS startup, the server creates **Ethernal** and the test account **srdjan@ethernal.tech** using the initial password entered privately during deployment. Updates preserve users and password changes. Sign in through the application; the previous `owner` Basic-auth credentials are no longer used in the default mode. Do not publish port 4173 to the Internet.

## HTTPS directly on 5.222.85.53

No domain is needed when this is the public IPv4 address assigned to your server. Allow inbound TCP 80 and 443 in the Hetzner firewall and the server's firewall. Existing web services must not occupy those ports. Keep SSH access available.

```sh
sudo bash /tmp/businessengine-hetzner.sh --install-docker --ip 5.222.85.53
```

Open `https://5.222.85.53` and sign in with the company account. Caddy obtains a publicly trusted, short-lived IP certificate from Let's Encrypt and handles renewal. TCP 80 must remain reachable for HTTP validation and TCP 443 for the application. This mode requires Caddy **2.10.1 or newer**; the script pulls the image and checks its version before stopping the existing application.

The script accepts canonical IPv4 addresses only: four decimal octets, each from 0 to 255, without leading zeros, a port or a path. Use the actual public server address. It parses the Caddy configuration before downtime, then checks `https://IP/api/config` through the local TLS listener using normal certificate validation and expects a protected `401` response without credentials. It retries certificate readiness for a bounded period; it never disables TLS verification. If issuance or the check fails, recovery restores the previous deployment when one exists. A successful container start alone is not reported as working IP HTTPS.

IP mode keeps the Node port internal to Docker. There is no DNS setup or self-signed browser exception.

References: [Let's Encrypt IP certificate availability](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability), [Caddy ACME issuer configuration](https://caddyserver.com/docs/caddyfile/directives/tls), and [default SNI for IP clients](https://caddyserver.com/docs/caddyfile/options#default-sni).

## HTTPS with your domain

Point the domain's DNS A record at the server's IPv4 address. If an AAAA record exists, it must also reach this server. Allow incoming TCP 80 and 443 in the Hetzner firewall; keep SSH access available. Existing web services must not already occupy 80/443.

```sh
sudo bash /tmp/businessengine-hetzner.sh --install-docker --domain business.example.com
```

Replace `business.example.com` with your real domain, then open `https://business.example.com`. Caddy obtains the TLS certificate automatically after DNS and connectivity are ready. The Node container is only reachable on the internal Docker network in this mode. Inspect Caddy logs if certificate issuance has not completed.

## Pull updates later

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh
```

The same command fetches `main`, accepts only a clean fast-forward checkout, builds the replacement while the old application runs, stops the app briefly for a consistent database backup, and checks the new container's health. A failed replacement attempts to recover the previous image, configuration and database. Interrupted or unsuccessful recovery reports where the files were kept. No Git reset, database deletion, or Docker volume pruning is performed.

Updates retain the current private, domain or IP mode. Existing installations with the older domain/private configuration are recognized automatically. To change the mode explicitly:

```sh
sudo bash /opt/businessengine/deploy/hetzner.sh --domain business.example.com
sudo bash /opt/businessengine/deploy/hetzner.sh --ip 5.222.85.53
sudo bash /opt/businessengine/deploy/hetzner.sh --private
```

## Files and operations

| Location | Contents |
| --- | --- |
| `/opt/businessengine` | Git checkout; avoid local edits in this deployment checkout |
| `/etc/businessengine/.env` | Username, password hash, origin, mode and domain/IP; root-readable only |
| `/etc/businessengine/credentials.txt` | Legacy Basic-auth credentials retained for rollback; not the SaaS login |
| `/etc/businessengine/ai.env` | AI provider, private API key and run limits; root-readable only |
| `/var/lib/businessengine/data` | Persistent SQLite database, outside Git and the container image |
| `/var/lib/businessengine/backups` | Timestamped stopped-app backups and deployment configuration |
| `/var/lib/businessengine/caddy-data` | Persistent TLS certificates |

Backups are retained automatically; monitor disk space and copy important backups off the server. Existing Cloudflare D1 or local development databases are **not** downloaded from Git or automatically migrated to this new Hetzner workspace.

For logs in private mode:

```sh
sudo docker compose --project-name businessengine --project-directory /opt/businessengine \
  --env-file /etc/businessengine/.env -f /opt/businessengine/compose.yaml \
  -f /opt/businessengine/deploy/compose.private.yaml logs --tail 100 app
```

For a domain, use `compose.https.yaml` instead. For direct IP HTTPS, use `compose.ip.yaml`. Request logs for `app` or `caddy`. Avoid posting `.env`, credentials, or database backups in issues.

For real first-stage research and 22 AI assessments of each of 100 plans, follow [AI setup](AI.md). The installer prepares configuration but does not start paid work. Missing API credentials block real PMF; existing demo results remain labeled. Real GTM and Marketing preparation use the configured AI connector. Stage 3 supports website publishing, enquiry capture and organic social scheduling through Postiz; see [Marketing setup](MARKETING.md). Stage 4 provides an owner-recorded Sales CRM; see [Sales workflow](SALES.md). Financial forecasts remain planning assumptions. No paid-ad spend or payment service is activated.

The same deployment supports [Gemini with Tavily research](GEMINI.md) using `configure-ai.sh --provider gemini`. The helper asks privately for both keys. The installer preserves the existing provider configuration and does not activate provider billing.

For [Munito through its EU inference endpoint](MUNITO.md), use `configure-ai.sh --provider munito`. It uses a private Munito key and Tavily search key, validates access without generation or search, and preserves saved provider identity on existing results.
