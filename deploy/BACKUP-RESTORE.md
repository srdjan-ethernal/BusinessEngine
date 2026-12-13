# Backup inspection and restore rehearsal

The Hetzner updater creates timestamped backups under `/var/lib/businessengine/backups`. It builds the candidate image before downtime, briefly stops the application, saves the data directory as `data.tar.gz`, then starts and checks the replacement. Existing configuration and deployment files are retained for rollback. See [deployment operations](README.md). Backups consume disk space; retain protected copies outside the server as well.

## Preserve the whole recovery set

Keep the consistent database snapshot, its associated encryption key, deployment configuration and required secrets together in private storage. The connector encryption key is normally beside the database as `business-engine.sqlite.marketing.key`; recreating a different key cannot decrypt existing connector settings. The data archive does not replace a separate protected backup of `/etc/businessengine`, including `.env` and `ai.env`. Record the application commit/image and backup timestamp.

Backups include personal information, sessions, submitted business material and approval records. Keep the backup directory private; do not place it in Git, a public web directory or a support issue. A database copied while the app is writing may depend on WAL files. Use the stopped-app deployment archive or a consistent SQLite snapshot, rather than copying only a live database file.

## Inspect a copy without starting the app

Extract a trusted backup into a **new private directory**. Keep the original archive unchanged and avoid the live `/var/lib/businessengine/data` directory. Inspect the copied database with Node.js 24 or the updated application image:

```sh
node scripts/verify-backup.mjs /absolute/private-copy/business-engine.sqlite
```

On Hetzner, for example, after placing the copy at `/root/businessengine-restore-check/business-engine.sqlite`:

```sh
sudo docker run --rm --network none --read-only --user 0:0 \
  --mount type=bind,src=/root/businessengine-restore-check,dst=/restore,readonly \
  --entrypoint node businessengine-app:current \
  scripts/verify-backup.mjs /restore/business-engine.sqlite
```

The read-only, network-isolated container mounts only that copy. Root inside this inspection container permits reading a root-private backup without making the files public. This command does not launch the application, migrations, workers or connectors.

The JSON result contains SQLite quick-check status, foreign-key violation count, selected table counts, archive count, job/email status totals, project JSON validity, saved PDF header checks and a main-file SHA-256 hash. It omits project text, names, credentials and message bodies. Missing tables are reported for operator comparison with the expected application version. A structural check can succeed on an older schema; missing tables alone do not make the command fail.

Compare the counts and status totals with a baseline recorded when the snapshot was taken. A zero exit status establishes only the checks listed in the report. It does not establish completeness against an absent baseline, full PDF validity or provider delivery state. The hash covers the main SQLite file, not separate keys, configuration or WAL files. A changing file, missing file or corrupt database fails inspection; the tool never creates a missing database.

## Restore rehearsal

Use a separate database and isolated test environment. Do not mount the live data directory or expose a rehearsal as the production origin. Keep outbound connections blocked and use controlled test connectors when exercising workers. Starting an ordinary restored app with live credentials may resume due work; inspection above avoids that risk.

Check that company memberships, saved work/checkpoints, PDF bytes, project archives, quotes, receipts, email approvals and message states survive. Accepted messages must remain accepted/sent; uncertain or already-submitted provider operations must follow existing reconciliation rules. Do not reset their status to force retries. Restore the original connector key when testing decryption, without introducing live outbound access.

Automated restoration tests exercise this behavior using substituted providers: a consistent SQLite snapshot is reopened separately, workers are run, retained data is compared and duplicate email/social sends are rejected. Upgrade tests separately start an older schema and confirm retained sessions, active-job fences, documents, scores and settings. These tests do not perform a production restore or verify external delivery history.

If a real replacement fails, retain the updater's logs and backup path. Its recovery keeps failed replacement data for inspection and attempts to restore the previous image, configuration and database. If recovery reports an error, inspect the preserved files before restarting; do not overwrite the remaining recovery set. A successful rehearsal is evidence for a specific backup and version, not permission to replace the live database automatically.

See [validation evidence](../docs/COMPARATIVE-PILOTS-VALIDATION.md).
