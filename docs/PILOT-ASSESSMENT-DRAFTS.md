# Saved pilot assessment drafts

Open **Operating model → Paid pilots → Assess agreed criteria**. The editor shows the exact frozen baseline, target and measurement method for each criterion, any open guarantee claim, the saved draft and the previous completed assessment when present.

## Prepare, save and resume

An active pilot or open-claim review can have an assessment draft. Each criterion supports **Not assessed yet**, **Met** or **Not met**, with optional unfinished evidence text. **Save draft** persists this preparation on the server. Reopen the editor or use another signed-in device to continue from that version. Typing makes no request; unsaved changes exist only in the open editor.

Draft saves do not change pilot status, frozen criteria, guarantee dates, receipts, refunds or referral eligibility. They can be made before delivery ends. My work and the pilot card identify a saved draft as unfinished preparation. The dossier records draft saves/discards explicitly as non-final events. Internal JSON includes the draft; the PDF continues to use only a completed assessment, never draft values as achieved results.

## Final review

Finalization is a separate action. The server retains the agreed delivery-end gate, every criterion needs a boolean outcome and at least 10 characters of measurement evidence, and the new editor requires an explicit review checkbox. Editing a criterion clears that checkbox. A new claim or completed assessment changes the draft context and requires an additional explicit context review. Saving entries alone does not dismiss that warning.

The final request carries the displayed draft version and FORGE revision. A successful finalization clears the active draft, retains its historical snapshots and updates the pilot through the existing `passed` or `refund_due` workflow. Successful criteria are still owner-recorded evidence; FORGE does not independently reproduce measurements. No money, email or annual subscription is executed by this feature.

## Concurrent work and failed requests

All draft writes use the existing atomic FORGE revision, trusted author and stable request ID. Two writers cannot overwrite the same saved revision. A transport retry of the same save keeps the same identity and does not append another draft version.

On failure, the open editor preserves the entered values. **Refresh context, keep my entries** reads the latest server state without discarding those values. If the revision changed, the user must compare and acknowledge the latest saved draft before using the kept version. A successful save followed by a failed refresh is reported as saved, with a refresh instruction. Closing a dialog/project prevents late responses from replacing another view. Closing after a successful mutation refreshes the parent pilot card.

**Discard draft** requires an explicit confirmation in the editor. It removes the active draft while keeping earlier versions in the pilot history; the version counter remains monotonic. Archived projects and completed/refunded pilots retain read-only access but cannot edit or finalize drafts.

## Storage and API

Drafts are additive fields in the existing `forge_pilots.data_json`: `assessmentDraftVersion` and `assessmentDraft` (version, results, context, trusted author and save time). Existing immutable event snapshots provide history. There is no new table, migration, dependency, AI key or generation cost.

- `GET /api/businesses/:projectId/forge/pilots/:pilotId/assessment` returns the current draft, frozen criteria, context and action readiness.
- `POST .../assessment-draft` saves partial results using the current FORGE revision and stable request ID.
- `POST .../assessment-draft-discard` removes an active draft with the same write protections.
- `POST .../assess` retains the original complete-assessment validation. Requests from the new editor additionally bind the saved draft version and explicit review/context acknowledgements. Existing explicit complete-assessment API calls remain compatible.

All routes retain company/project isolation and archive fencing. Reads do not write or dispatch work. Public demo assets include the controller without loading a company session or reading company drafts. Docker includes the new file.

## Verification

Final full regression: **762 passed, 0 failed, 0 skipped**, approximately 260 seconds. Standalone portfolio/migration checks passed. After the final read-only heading refinement, all nine focused assessment UI, public-demo and Docker asset checks also passed.

Automated coverage exercises partial/pre-delivery saves, exact frozen terms, unchanged receipts/guarantees/PDF results, restart persistence, trusted authors, replay safety, stale/concurrent writers, monotonic versions after discard, claim-context review, finalization gates, foreign IDs and archives. UI coverage verifies escaping, no requests while typing, retained input on failures, stable retry identities, comparison after a conflict, review invalidation, successful-save/failed-refresh messaging and closed-route isolation.

Browser verification used an isolated local database and clearly synthetic commercial records: a partial draft was edited and saved, the editor was closed and reopened with its content intact, an incomplete/unreviewed assessment could not finalize, and explicit complete review updated the pilot to `passed`. Closing refreshed the parent card and removed the active-draft marker. No browser errors, external AI requests, emails or money transfers were recorded. This does not establish a real customer outcome or deployment to Hetzner.
