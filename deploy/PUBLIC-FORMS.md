# Public form and email protection

Update through `sudo bash /opt/businessengine/deploy/hetzner.sh`. The script creates a persistent 32-byte proxy token in the private deployment configuration. Both Caddy modes overwrite visitor-address and proxy-token headers. Node uses the supplied address only with the matching secret; untrusted `X-Forwarded-For` and custom headers are ignored. The app port must remain private as in the supplied Compose files. The current setup assumes clients connect directly to Caddy; a future CDN needs its own reviewed client-address configuration. Do not expose the proxy token to the browser or paste it into logs.

Node creates the new tables on startup. The hosted D1 edition uses migration `0014_public_form_security`. Existing records are retained; no old email sequence is approved by migration.

## Public enquiries

- Limits are persisted in SQLite and shared by workers: 5 valid submissions per client/campaign per minute, 20 per client across campaigns, and 60 per campaign. Limit updates are atomic. A rejected request does not consume another bucket's allowance. Expired limit rows are removed in bounded batches.
- Honeypot, consent, body and input validation remain. Addresses are trimmed and case-normalized. Repeated submissions for the same campaign/address return the same acknowledgement and do not create another enquiry. Historical duplicates remain stored, but counts and qualification use distinct normalized addresses.
- Visitor keys use a secret-keyed, campaign-scoped daily hash of address and user agent. Repeat visits that day and known bot user agents are excluded from new counters. This estimates visits; it does not prove a human visitor. Historical traffic may contain repeats. Visits are excluded from ranking entirely.
- Only owner-qualified contacts influence Marketing performance and automatic paid Sales draft preparation. Qualification can be withdrawn. Later contact reviews do not rewrite a finalized stage selection.

## Email delivery

Public input and project-wide activation cannot authorize an email. The owner reviews the address, proposal and all four messages, then approves the saved version. Approval is tied to the sender, recipient, input hash and immutable payload hash and is checked again before dispatch. Previously queued messages without this approval remain held. Pending initial emails and follow-ups keep their existing attempts, provider receipts and deduplication windows. Reply, bounce, suppression, pause, archive and unsubscribe protections still apply.

This release uses owner approval rather than email verification or CAPTCHA. The form acknowledgement does not trigger a confirmation email. Distributed spam can still create unreviewed entries within the campaign limit, but cannot count as qualified evidence, initiate automatic paid drafting or send messages without owner action.
