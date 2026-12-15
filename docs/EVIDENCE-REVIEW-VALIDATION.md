# BE-011 / BE-012 implementation verification

15 December 2026, Europe/Belgrade.

This package adds manual source inspection/assessment, bounded explicit public-text snapshots and conservative context-change warnings. It does not claim automated truth verification, semantic dependency analysis, automatic regeneration or validation of real customer demand.

The full Node suite passed **632 tests with zero failures**, with four concurrent processes. The standalone portfolio regression passed. After the full run, focused source-history, knowledge, generation and UI checks passed **30 tests** following a refinement that historical assessments display their exact original claim text. A separate ten-test check covered explicit simulation/provider labels on imported references. No production deployment was performed.

## Automated evidence

- `tests/evidence-review.test.mjs`: saved citation browsing/import without network or AI; honest unknown metadata and model-finding labels; exact source identity; immutable human assessment versions and original claim text; no automatic copying to a new claim version; supporting passages checked against recorded/fetched text; invalid metadata, forged authorship and foreign IDs rejected.
- Fetch tests cover concurrent duplicate requests making one attempt, an explicit one-minute cooldown, retained failed attempts/earlier snapshots, script stripping, content hashes, unavailable gaps without diagnostic leakage and snapshot-history limits. The real existing fetch guard is exercised with private DNS and a transport that must never connect. Existing website tests also verify pinned DNS, redirect checks, bounded content and private/mixed address rejection.
- Archive during a pending request rejects late content while retaining the reference and interrupted attempt. Company/project-only deletion cascades through details, assessments and fetches. No schema upgrade rewrites old evidence records.
- Pure impact checks distinguish missing/incomplete provenance, changed thesis fields, changed/added claims and newer human assessments. A version-number change alone is not represented as a changed field. Captured input objects are not mutated.
- `tests/process-e2e.test.mjs`: three controlled complete flows, including 1/7-plan and existing-website cases. A buyer change after publication and accepted Sales work creates campaign/quote warnings; original v2 context is readable. Stage outputs, campaigns/posts, accepted quotations, approvals, email outbox and receipts are compared before/after and remain unchanged. No additional social/email transmission occurs.
- `tests/saas.test.mjs`: authenticated review/snapshot operations, server attribution, anonymous snapshot rejection, foreign-company read/write rejection and stale-company fetch rejection. Its private-address snapshot attempt is blocked before a network connection.
- UI tests cover escaped field-change values, clear original-context action, unknown historical provenance, route guards, unconfigured public demo and ignored late responses. Existing migration parity/repeatability, older-database preservation, workflow and backup checks remain in the full suite.

## Browser evidence

The local browser check used the explicitly controlled private preview fixture and a synthetic saved reference. It recorded an insufficient-evidence judgment, read the resulting context warning and original captured inputs, explicitly attempted a private-address reference (safely recorded unavailable), imported a simulated saved citation and saved a corrected unavailable-source assessment. Both assessment versions remained visible with unknown metadata labelled explicitly. No real market source, model generation, publication or email was used for these checks.

Desktop output context was inspected. At a 390 CSS-pixel viewport, document content width equalled client width (375 pixels), without horizontal document overflow. Temporary viewport settings were reset. The public demo retains the server-only knowledge notice through the existing isolation checks.

The preview fixture and automated model/social/email implementations are synthetic. Live citation relevance and model behavior require real pilot review; the product never upgrades a human assessment into verified truth automatically. A successful public-text response is not source credibility or claim support. Missing historical context remains unknown. Existing approval rules remain in force; context warnings do not themselves approve, block, publish or resend content.

Instructions: [evidence review and context changes](../deploy/EVIDENCE-REVIEW.md).
