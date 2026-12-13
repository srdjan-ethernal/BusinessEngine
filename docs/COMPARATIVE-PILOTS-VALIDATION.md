# BE-008 / BE-040 implementation verification

13 December 2026, Europe/Belgrade.

**BE-008:** the comparative pilot workspace and recording protocol are implemented. The actual external-tool comparison is still pending. No competitor trial, paid generation, provider ranking or measured competitive advantage is claimed.

**BE-040:** automated regression coverage now includes comparison-data isolation, upgrade preservation and a separate-database restore rehearsal. A read-only backup inspection utility and operator procedure are included. No production restore or Hetzner deployment was performed as part of this package.

## Evidence

The final full Node suite passed **606 tests with zero failures**. The standalone portfolio regression script also passed. Prepared migration/schema parity and repeatability are included in that suite. Focused comparative, backup and upgrade tests passed during implementation.

| Area | Evidence and result |
| --- | --- |
| Comparative protocol | `tests/comparative-pilots.test.mjs`: three permission-gated versioned briefs; exact tool versions; source/provenance, effort and cost records; immutable output, review and report versions; no AI invocation or wizard mutation. |
| Fair comparison | Reports require two common tool versions across all three current cases. Latest reviewer corrections and equal case weighting are tested. Incomplete coverage blocks a report; changed briefs invalidate current coverage while old snapshots remain unchanged. |
| Blinding and content | Blind projections hide identities, source notes and peer scores. UI tests cover escaped submitted content, explicit unknown cost/time and controlled human-judgment presentation. Blinding remains procedural: members can choose the identities view. |
| Concurrent saves | Stable request replay does not duplicate work; changed request content, stale revisions, forged attribution and foreign identifiers are rejected. Archive writes are blocked and project deletion cascades only through its own comparison data. |
| Company isolation | `tests/saas.test.mjs`: anonymous access, stale company scope, shared project IDs across two companies and foreign pilot/detail/export/report requests are covered alongside existing project writes, PDF and log-export isolation. |
| Upgrade preservation | `tests/upgrade-preservation.test.mjs`: start a database from the schema before migration 0022; retain the original user/session, project, active job fence and PMF lease, accepted checkpoints, PDF bytes, scores and settings. No new provider work is triggered. |
| Consistent restore | `tests/process-e2e.test.mjs`: create a consistent SQLite backup after a controlled workflow, open it as a separate database and run substituted workers. Checkpoint, job and approval records, archive, quotes and receipts are preserved. Already accepted email and social work is not sent again. |
| Offline inspection | `tests/backup-inspection.test.mjs`: read-only checks and hash leave the copied file unchanged and omit private text. Missing files are not created; corrupt files fail. The tool starts no workers or connectors. |
| Routing and public demo | `tests/server-client.test.cjs` and comparative UI tests: intended-project deep links, unknown-project guards, disabled public/unsaved-project views and stale asynchronous responses are covered. Public browsing starts no pilot API work. |

## Browser checks

The local SaaS browser check used an explicitly labelled controlled fixture with two synthetic tool versions and six synthetic outputs. It completed the remaining review, saved findings and development decisions, opened the frozen report and downloaded its Markdown. The downloaded text retained the controlled-data limitation. Editing a brief created a new version, retained the prior report and disabled a new report until comparable current outputs exist.

Desktop and 390 CSS-pixel mobile layouts were inspected; the mobile document had no horizontal overflow. The public demo showed the server-only notice instead of private fixture data. No real AI generation, subscription purchase, publication or email was performed.

## Remaining validation

Collect permitted real outputs for all three final brief versions, record exact tool versions and actual effort/cost sources, and conduct independent review where practical. Controlled test outputs establish workflow behavior, not model quality. The rubric does not prove customer demand and its means are not success probabilities.

The existing backend isolation tests provide regression evidence, not a formal penetration test. Offline structural checks are not an external-delivery audit or proof that a backup contains all expected records. Test a specific protected production snapshot in an isolated environment before relying on it for recovery. Live rollout and any production restore remain separate operator actions.

Instructions: [comparative pilots](../deploy/COMPARATIVE-PILOTS.md), [backup inspection and restore rehearsal](../deploy/BACKUP-RESTORE.md).
