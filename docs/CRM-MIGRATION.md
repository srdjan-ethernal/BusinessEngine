# CRM and outreach in FORGE

The source is [srdjan-ethernal/crm](https://github.com/srdjan-ethernal/crm), inspected at `9be74ee308ef1d7432fad9ec1a0576d1ac9a365a`. Its deployed Hugging Face application uses private database data that is **not** contained in GitHub. This implementation does not claim that production contacts have already been migrated.

Open a saved FORGE project, then **CRM & outreach** in the sidebar or project overview. CRM does not require completing research or Marketing first. Each company/project has its own workspace. The existing Company & team / Administration screens remain the authority for users and permissions.

## Functionality brought across

| Original CRM workflow | FORGE implementation |
|---|---|
| Organizations, projects and team | Existing SaaS companies, projects and memberships; source projects are imported separately into the chosen FORGE project. No source login or administrator privilege is imported. |
| Prospect companies, categories, regions, notes | Accounts, filters/search, editable records, archive/restore. |
| Shared cold contacts and private warm connections | Contacts with server-enforced user ownership. Private actions/comments, AI drafts and exports retain their scope. |
| Contact claiming | Reserve/release shared leads; concurrent reservations use an atomic revision check. |
| LinkedIn first messages and two follow-ups | Editable template drafts, reusable templates/campaign briefs, explicit manual-send history. Defaults: follow-up 1 after 4 days, follow-up 2 after another 7 days. |
| Pipeline and next actions | Ten stages, due follow-up queue, accepted/replied/meeting transitions create next-action tasks. Marking sent never sends a message. |
| Calls, emails, tasks, meetings, notes, comments | Typed actions, due dates, assigned team member, outcome, completion, task comments and history. |
| Watchlist / engagement | Contact watch flag; AI comment drafts and manually recorded engagement tasks. No automated LinkedIn scraping/commenting. |
| Warm introductions | Colleague names and connection counts by account, internal intro requests/outcomes. The colleague's private people/details are not exposed. |
| AI cold discovery | Configured FORGE AI/search connector, attributable retrieved evidence URLs, unverified candidate preview before import. No guessed email addresses. |
| Personalization, email, call, comment drafting | Request on demand; private captured input and outputs; manual prompt + validated pasted JSON also work without a configured AI key. |
| LinkedIn CSV import and AI matching | Connections.csv, generic CSV, first XLSX worksheet; up to 800 loaded rows per AI matching request; matched connections import as private. |
| Apollo / Hunter enrichment | Optional per-project encrypted keys, proposal preview and explicit apply; no qualification or sending on apply. Automatic lookup is opt-in: one candidate every 12 minutes, daily request allowance 1–20, unknown attempts count. Provider billing/credits are separate. |
| Marketing documents and post generation | Retained original files, extracted text, PPTX slide attribution, AI/manual draft generation, LinkedIn/X calendar and imported posted history. |
| Publishing | Copy a CRM post into a paused, editable Marketing post for review. Existing Postiz content/media approval and publishing controls remain mandatory. Copying does not publish or enable automation. |
| Sales | Qualified **shared** CRM enquiries can create one linked opportunity in a current eligible Sales workspace. Existing Sales quotations, AI drafts, approvals, Resend delivery, follow-ups and receipts are reused. |
| Newsletter | Subscriber records and consent evidence; digest drafts from manually recorded posts published in the last 14 days; copy draft/BCC. Legacy active subscriptions stay pending; opt-outs remain unsubscribed. |
| Analytics / data export | Visible-contact funnel, due/overdue actions, assignee workload, history and actor-scoped export. Historical sends/posts and manually recorded outcomes are not provider delivery receipts. |

Original anonymous subscription URLs/tokens, login hashes/reset links, hardcoded sample decision makers, global provider keys and the old global auto-enrichment worker are **not carried over**. Public enquiries continue through FORGE's existing protected Marketing forms. Newsletter sending/public signup has not been added to the Resend sales sender. CRM campaigns are reusable briefs/drafts, not a second bulk sender.

## Migrate from Neon using the SQL editor

1. Open the existing CRM's **Neon SQL Editor**, selecting the database and branch actually used by Hugging Face.
2. Find the source project:

   ```sql
   SELECT "Id", "Name" FROM "Projects" ORDER BY "Id";
   ```

3. Download [export-team-crm-neon.sql](../scripts/export-team-crm-neon.sql), also available from **CRM → Import → Download Neon export SQL**. Replace `SELECT 0::integer AS project_id` with the selected numeric ID. Run the whole read-only transaction. Do not paste a connection string into chat or commit an export to Git.
4. Save the single `export` JSON cell to a private `.json` file. A Neon result JSON array containing one `{ "export": ... }` object, or a CSV with one `export` column, is also accepted. Keep JSON under 1.9 MB / 5,000 normalized CRM records per batch; the CLI below prepares larger batches automatically. CSV is limited to 1.5 MB.
5. In the **target FORGE project → CRM → Import**, load the file, choose **Team CRM**, and keep a stable source name such as `teamcrm-neon-project-12`. The source project ID is read from the export; it can also be entered explicitly.
6. Map each legacy private owner to an active FORGE company member. Create missing users in Company & team first. Only company owners/administrators can assign imports to another user's private ownership. Unmapped private records block commit.
7. Preview counts, duplicates, errors and source outreach settings. Optional settings import only works when target outreach settings are empty. Commit the reviewed preview. For multiple packages, use the listed order and the **same source name** every time.
8. Check counts and several private/shared contacts, stages, actions and subscriber opt-outs. Keep the old CRM intact until this review is complete.

The SQL editor export includes attachment metadata and raw-byte SHA-256, not the original PDF/PPT bytes. Download originals using the existing CRM and transfer them to the corresponding pending item in **Materials**. A matching hash is required when the export provides one. File contents are never recovered from a GitHub URL or guessed disk path.

**Validation boundary:** the exporter is tested against representative SQLite fixtures and strict field allowlists. A live Neon SQL export has not been executed from this workspace; schema differences or database access must be checked on the user's source database. The SQL uses PostgreSQL's built-in `sha256(bytea)`.

## Read-only CLI export, including original files

Requires Node 24+. PostgreSQL mode also requires the official `psql` client on PATH. Run on a trusted machine with access to the source database. Use an output directory **outside any Git checkout**; existing output folders are never overwritten.

```sh
# SQLite: read-only connection and a consistent read transaction.
node scripts/export-team-crm.mjs --sqlite /private/backup/crm.db --list-projects
node scripts/export-team-crm.mjs --sqlite /private/backup/crm.db --project 12 --out /private/crm-export-12

# PostgreSQL: set TEAM_CRM_DATABASE_URL privately on this machine first.
# The URL must use sslmode=verify-full. Configure PGSSLROOTCERT if your psql
# installation needs a provider CA certificate. Do not disable TLS verification.
node scripts/export-team-crm.mjs --postgres --list-projects
node scripts/export-team-crm.mjs --postgres --project 12 --out /private/crm-export-12
```

The password is passed to `psql` through its environment, never command-line arguments or printed diagnostics. Extraction uses a read-only repeatable-read transaction and explicit field allowlists. Each export contains `manifest.json`, ordered `team-crm[-NNN].json` packages, and a `materials/` folder of original bytes. Source IDs, ownership, action/comment relationships, source-created dates, outreach flags, stages, posted URLs and opt-outs are retained. Templates/target regions/tags can be imported into empty CRM settings. Active newsletter records are pending until opt-in evidence is recorded.

The source database is unchanged. Existing FORGE records are not overwritten during import; stable source IDs prevent duplicates, and re-import can only tighten contact opt-outs/subscriber unsubscription. An import error blocks the entire commit. Previously sent messages do not become queue items. Material transfer is private to the selected company/project.

## Operational notes

- Deploy the updated repository with the normal Hetzner deployment script. SQLite creates the CRM tables and audit triggers at startup; Drizzle migration `0025_crm_outreach.sql` covers prepared migrations.
- CRM uses the existing persistent marketing connector encryption key. Back it up alongside the database. API keys are only entered in the private connection forms and never returned in API snapshots.
- AI jobs use existing project request/token allowances, durable reservations and shared **metadata-only** communication logs. Warm relationship input/output remains in the requesting user's private CRM job. Unknown usage remains reserved; interrupted jobs do not automatically restart. Request another attempt explicitly after review.
- Archive/deactivate stops new work. Project deletion cascades CRM tables and log history. Source and target companies/projects are always independently scoped.
- Reads, importing history, copying a template, generating a draft and applying enrichment do not send email, publish, create login accounts or activate subscriptions.
- Storage/import bounds: 20,000 CRM records/project; 5,000 normalized records/import; 100 retained previews; 100 material versions and 200 MB/project; 20 MB/original file; first XLSX worksheet only. PDF/DOCX/plain text extraction uses the existing 8 MB reader; larger/scanned/legacy PPT files remain original-only and need extracted text or manual AI attachment. XLSX formulas/macros and external document resources are never executed.

## Acceptance checks

Automated tests cover tenant/user privacy, private child records and exports, concurrent claims, idempotent import and AI jobs, source ownership mapping, repeat imports/opt-outs, selected-project export, omitted credentials, original file hashes, CSV and Office parsing, project-wide AI caps, unknown usage, private AI log payloads, evidence grounding, archive cancellation, and optional enrichment proposals/keys/limits.

The local browser check created a synthetic project/account/contact, generated an outreach draft, recorded a synthetic accepted connection and verified the next-action task. It also uploaded a synthetic Team CRM export, mapped the private owner, reviewed/committed five records with source outreach settings, verified warm/cold counts and follow-up history, and checked that an imported unsubscribed contact remained unsubscribed. No live AI, Apollo/Hunter, Postiz or Resend requests were made for that check. Production deployment and migration of the user's actual Neon data still require the private export and target-server update.

Validation recorded: the complete 651-test suite and the portfolio regression suite passed. After the final connector-contract check, all 21 CRM tests also passed, including a Gemini/Tavily request with a zero-token search reservation followed by a separately billed model request. Synthetic browser import and pipeline checks are described above.
