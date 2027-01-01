# Pilot dossier, history and progress report

Open **Operating model → Paid pilots → Open pilot dossier**, including from the exact pilot selected by My work. The dossier shows the frozen operating-model version, current status, a text preview of the PDF and the pilot's saved event history. The history includes agreement creation, offer, payment, delivery, assessments, guarantee claims, refunds, closure, referral payout and annual-offer creation where those events exist.

Events are newest first, with Europe/Belgrade display times and their recorded author. Equal timestamps use insertion order, so several saves made in the same millisecond remain in order. Event data can be expanded for internal review. The view shows 50 events per page and binds later pages to the displayed FORGE revision. A changed ledger requires reloading; it cannot silently combine an old agreement with new history. Idempotent replays do not add events. Missing historical events are not reconstructed.

## Downloads

**Download PDF progress report** generates a real A4 PDF from the frozen pilot and saved outcomes, without an AI request. Six sections cover the buyer/scope/model version, pre-agreed criteria, delivery and guarantee dates, recorded assessments, owner-recorded pilot amounts and the three frozen annual tiers. An unassessed criterion remains **Not assessed**. A refunded pilot shows its original receipt, full refund and net recorded receipts separately; retained claim history does not become another open refund obligation. A separate annual draft is not represented as acceptance, activation or payment.

The report is an on-demand snapshot, not a newly persisted or independently certified document. Review it before sharing. It omits referral identities/payouts, banking references and raw model-rights/artifact evidence. Scope, agreement text, version identifiers and measurement evidence are owner-entered text and can still contain private information. Unsupported font characters cause an actionable PDF error rather than silent text loss; the original text remains available in JSON.

**Download internal JSON** includes the frozen pilot, owner-recorded model evidence, blueprint identity, report projection and complete pilot-specific event snapshots. This file contains private references and is intended for internal review. The dedicated export is bounded at 2,000 events; if exceeded, use the existing whole-project ledger export or paginated dossier history. There is no silent truncation.

Downloads are bound to the displayed revision. If any FORGE ledger change makes that version stale, the server returns a conflict and the user must reload. Closing the dialog, changing project or switching company prevents a late download from being delivered to the old view.

## API and access

- `GET /api/businesses/:projectId/forge/pilots/:pilotId/dossier`
- `GET .../dossier?offset=50&revision=:savedRevision`
- `GET .../pdf?revision=:savedRevision`
- `GET .../export?revision=:savedRevision`

All routes retain existing authenticated company/project access. Foreign and missing pilot IDs return 404. Reads and exports remain available for archived projects. The service checks the FORGE revision before and after assembling each snapshot; concurrent writes return 409. Binary downloads use the normal same-origin fetch path and tenant-scope protections. Responses use private/no-store headers. No read creates an event, AI/media job, email, payment, refund or payout.

No database migration, dependency or new credential is required. The Docker package and static asset registry include the new interface file. Existing plan and pitch PDF defaults retain their behavior; pilot reports have their own labels and evidence notices.

## Verification

Final full regression: **750 passed, 0 failed, 0 skipped**, approximately 120 seconds. The standalone portfolio/migration checks passed. The final history-navigation refinement also passed all six dossier UI/public-demo tests, including returning to offset zero with the original displayed revision. Both SaaS and legacy anonymous-demo modes serve the new static controller while retaining their session/API isolation.

Automated coverage includes frozen agreement/model versions after blueprint changes, absent measurements, claim/failed-criterion/refund history, successful closure and annual drafts, event ordering/replays, private-field exclusion from PDF, full internal export, archives/company isolation, revision-bound pagination/downloads, a write injected during a read, unsupported characters and preserved JSON. UI/client checks cover escaping, late responses, closed dialogs, download failures and same-origin binary handling. Existing PDF layout and Docker asset checks also pass.

The production UI was exercised against an isolated local database with synthetic commercial records. Opening the dossier, viewing seven events, previewing the assessment and downloading both formats worked without browser errors. The downloaded PDF and JSON were reopened and checked. The eight-page PDF was rendered with Poppler and every page visually inspected, including Unicode text, criteria, outcome evidence and refund/net amounts. These checks do not establish a real customer outcome, bank transfer, independent model verification or a Hetzner rollout.
