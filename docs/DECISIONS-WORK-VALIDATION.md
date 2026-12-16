# My work / BE-014 verification

Implemented the decision journal and a company-scoped daily work view, building on the existing CRM, Marketing, Sales and project-knowledge services.

Validated behavior:

- Decisions capture exact thesis/claim versions, evidence text/limitations, linked human assessments and output references. Later changes produce review notices while the historical choice and snapshot remain unchanged.
- New decision versions use the existing knowledge revision and stable request receipts. Concurrent writers, reused IDs with different content, forged actors, foreign references, inactive assignees and invalid dates/options are rejected.
- Company boundaries, private CRM child records, assignment filters, opt-outs, archived parents/projects, current Marketing/Sales inputs, reminder dates and pagination are enforced by the server.
- A later evidence assessment can surface a decision before its future review date; recording a reviewed version clears that context warning.
- Reopening the database preserves history. Deleting a project cascades its decision versions. Prepared migrations and the canonical SQLite schema remain equivalent.
- Source links open the relevant CRM record, decision, Sales workspace section or exact owned Marketing enquiry, including an enquiry older than the ordinary 200-row list.
- Browser rendering escapes submitted values. Public demo views make no company-work requests; delayed responses cannot replace a deactivated view.

Validation performed on 2026-12-16:

- Complete Node test suite: **663 passed, 0 failed**.
- Portfolio/migration browser regression suite: passed.
- New focused decision/work API and interface checks: passed.
- JavaScript syntax checks and Git whitespace checks: passed.

The real browser connection timed out before manual inspection could be completed. That manual check is not claimed complete. Automated interface and HTTP/service checks use controlled fixtures; no live AI generation, Postiz publication or Resend delivery was performed. Production deployment on Hetzner is not part of this commit.
