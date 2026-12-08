# Deploy BusinessEngine on Hetzner

The script installs or updates the application from `srdjan-ethernal/BusinessEngine`, branch `main`, on an Ubuntu or Debian server. It runs Node.js 24 and SQLite in Docker Compose. This is one password-protected owner workspace; Hetzner does not use the ChatGPT sign-in from the Sites edition.

## First installation

Connect to your server with SSH. Download the script, inspect it if desired, then run it:

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh --install-docker
```

`--install-docker` installs missing Docker packages from Docker's official signed apt repository. An existing Docker installation must include Compose v2.20 or later. If `curl` or `git` is missing, install it with the operating system package manager. The script does not change SSH or firewall rules.

Without a domain, the application is available only through an SSH tunnel. On your own computer, keeping this command running:

```sh
ssh -L 4173:127.0.0.1:4173 YOUR_USER@YOUR_SERVER_IP
```

Open `http://localhost:4173`. Keep the local tunnel port at 4173 to match the application's Host checks. Retrieve the generated login on the server:

```sh
sudo cat /etc/businessengine/credentials.txt
```

The username is `owner`. A random password is created once; updates preserve it. HTTP authentication is protected by the SSH tunnel in private mode and by TLS in domain mode. Do not publish port 4173 to the Internet.

## HTTPS with your domain

Point the domain's DNS A record at the server's IPv4 address. If an AAAA record exists, it must also reach this server. Allow incoming TCP 80 and 443 in the Hetzner firewall; keep SSH access available. Existing web services must not already occupy 80/443.

```sh
sudo bash /tmp/businessengine-hetzner.sh --install-docker --domain business.example.com
```

Replace `business.example.com` with your real domain, then open `https://business.example.com`. Caddy obtains the TLS certificate automatically after DNS and connectivity are ready. The Node container is only reachable on the internal Docker network in this mode. Inspect Caddy logs if certificate issuance has not completed.

## Pull updates later

```sh
sudo bash /opt/businessengine/deploy/hetzner.sh
```

The same command fetches `main`, accepts only a clean fast-forward checkout, builds the replacement while the old application runs, stops the app briefly for a consistent database backup, and checks the new container's health. A failed replacement attempts to recover the previous image, configuration and database. Interrupted or unsuccessful recovery reports where the files were kept. No Git reset, database deletion, or Docker volume pruning is performed.

Updates retain the existing domain/private mode. To change it explicitly:

```sh
sudo bash /opt/businessengine/deploy/hetzner.sh --domain business.example.com
sudo bash /opt/businessengine/deploy/hetzner.sh --private
```

## Files and operations

| Location | Contents |
| --- | --- |
| `/opt/businessengine` | Git checkout; avoid local edits in this deployment checkout |
| `/etc/businessengine/.env` | Username, password hash and origin; root-readable only |
| `/etc/businessengine/credentials.txt` | Initial generated username/password; root-readable only |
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

In HTTPS mode, use `compose.https.yaml` instead and request logs for `app` or `caddy`. Avoid posting `.env`, credentials, or database backups in issues.

Agent assessments, market metrics and financial figures remain simulated in this release. The deployment script does not activate external AI, advertisements or payments.
