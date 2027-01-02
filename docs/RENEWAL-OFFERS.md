# Annual renewal offers and payments

**Renewal offers and payments** connects the saved annual agreement to a separate commercial quotation for its proposed next year. Open it from the pilot's operating-model card after recording annual agreement dates. The original pilot contract, first annual quote, receipts, onboarding evidence and recorded annual period remain unchanged.

## Prepare a renewal proposal

Choose one of the three tiers frozen in the pilot agreement. The editor shows its exact annual price, scope and limits before acknowledgement. Enter proposed start/end dates: the start must follow the recorded source-period end, and the proposed period must cover 365 or 366 inclusive days. A gap after the current period is allowed and remains explicit. Dates are proposals rather than an activated service period.

Creation requires an active project, recorded handover, a scoped accepted source annual quote, saved agreement dates tied to that quote, and a current Sales workspace containing the same pilot candidate. Recorded non-renewal intent blocks creation until a later explicitly reviewed follow-up is recorded. Source payment/price inconsistencies remain visible; a new draft cannot resolve them.

An acknowledged draft creates one separate Sales opportunity and quotation, using the frozen buyer and tier. Its item and notes identify the proposed annual renewal dates and source-term version. It does not send email, charge money, advance the saved term, activate/renew service or add a referral share. Referral remains tied only to the successful paid pilot.

Only one open/accepted/unresolved renewal offer is permitted per pilot. An unavailable quote link or any recorded receipt also prevents duplicate creation. A rejected or cancelled offer with no recorded receipts permits a newly reviewed proposal; the old one remains in history. An accepted offer remains a commercial commitment even if it has not been fully paid, so it cannot be silently replaced. This delivery prepares and tracks renewal offers; it does not rotate the active agreement or authorize another renewal cycle automatically.

## Sales responses, receipts and daily work

Each saved renewal card shows the actual scoped quote state, original reference, proposed dates, recorded receipts, accepted balance, excluded void count and original Sales links. It flags historical workspaces, changed source agreements, price drift and excess legacy receipts. A missing/mismatched link displays an unavailable notice without foreign quote details.

**Open renewal quote** selects that exact quotation in its original workspace, with the existing reviewed buyer-response controls and printable quotation download. **Review renewal receipts** filters to that exact quote. Accepted buyer responses, partial/full recorded receipts and receipt voids use the existing owner-recorded Sales ledger. They do not collect or bank-verify money. Renewal totals are separate from pilot and first-year annual receipts, count duplicate quote links once, and do not establish ARR, activation or renewal revenue.

My work adds **Renewal offers and payments**. Drafts produce an unscheduled quotation-review item; accepted quotes with a remaining recorded balance produce a receipt-review item. Full recorded payment removes that obligation; voiding a receipt restores it. Rejected/cancelled quotes do not generate payment work. Links carry the exact quote and original workspace. Quote expiry is not treated as a payment due date. Company scope, inactive companies and project archive filtering follow the existing rules.

## Withdraw an outdated unaccepted draft

An unaccepted draft with zero recorded receipts can be withdrawn through this workspace after an explicit review and a reason. The action cancels the exact quote, closes its separate opportunity without a sale and retains the quote, original proposal metadata, reason and audit history. It does not send a cancellation message. Accepted proposals and proposals with recorded receipts cannot be withdrawn this way.

This dedicated action also works when upstream changes made the original Sales workspace historical. Normal historical Sales editing remains read only; the reviewed withdrawal is the explicit scoped exception for an unaccepted renewal draft. Open a current Sales workspace to prepare a replacement afterward. The new proposal gets a new opportunity/reference and does not overwrite the historical one.

## Source changes and email approval

Correcting the source annual period marks existing proposals as changed rather than silently rewriting their dates. Review or withdraw the original draft before preparing a replacement. Historical accepted responses and receipts remain truthful records.

The existing email-review workflow recognizes renewal quotes but retains its exact recipient/message review and sending authorization. Merely reading its four-message preview creates no queue and sends nothing. A changed source-term version, mismatched source quote, reopened handover or recorded non-renewal intent makes the renewal draft ineligible for email preview/dispatch through the FORGE policy guard. Pending delivery rechecks that source context. Already sent/provider-accepted messages are not recalled by a later local change.

## API and storage

- `GET /api/businesses/:projectId/forge/pilots/:pilotId/renewal-offers` returns source revisions, tiers, actual offer states, separate totals and creation/withdrawal readiness.
- `POST .../renewal-offer` takes the proposed dates, frozen tier, explicit review, stable request ID, expected FORGE/Sales revisions and source term version.
- `POST .../renewal-offer-withdraw` takes the exact quote ID, reason, explicit review, stable request ID and displayed FORGE/selected-quote Sales revisions.

The existing transaction checks the project/company, archive fence, source agreement and all relevant Sales revisions before saving. A concurrent decision/payment cannot permit another proposal or withdraw an accepted draft. Identical successful retries add no duplicate quote, opportunity or event. Source and target Sales workspaces may differ; both are fenced. Trusted session identity supplies the author.

Proposal metadata is additive `renewalOffers` data in existing pilot JSON. Quotes, opportunities, receipts and activities use existing Sales tables; immutable FORGE events retain proposal/withdrawal snapshots. Pilot dossiers and internal JSON exports include this history. The existing shareable PDF projection remains unchanged. Frontend failures preserve entries and retry identity; refreshing context requires comparison before using kept dates/tier, and successful-write/failed-refresh is reported as committed. Closed views ignore late responses.

No migration, new dependency, credential, AI call or external message is introduced by preparing/withdrawing a draft. Docker/static packaging and the anonymous demo asset allowlist include the new controller without exposing company data. Deploy with the normal Hetzner update process.

## Verification

Final full regression: **853 passed, 0 failed, 0 skipped**, approximately 235 seconds. Final focused validation passed **31 tests** across renewal backend/editor, Sales UI and Docker assets. The portfolio/migration suite passed. An earlier full run encountered two existing Munito-helper process timeouts under load; all four isolated Munito checks and the final full rerun passed without weakening assertions or changing the configuration scripts. Coverage includes separate quotes/opportunities, frozen pricing, source-date and review gates, decisions/partial/full receipts/voids, duplicate prevention, historical draft withdrawal and replacement, archives, foreign companies/links, stale/replayed saves, a Sales mutation immediately before transaction, source-context email invalidation, database restart persistence and escaped frontend content.

An isolated local HTTP test created a renewal quote, recorded its buyer response and a synthetic EUR 1,000 receipt, verified the EUR 2,600 remaining balance and exact My work link, and confirmed that the original annual EUR 3,600 receipt/term were unchanged. It also checked that the new asset and application HTML were served.

After transient browser-connection failures recovered, an isolated browser workflow created a draft, withdrew it with a reason, prepared a distinct replacement, recorded a synthetic accepted response and a EUR 1,000 partial receipt, then verified the cancelled history and EUR 2,600 renewal balance. No browser errors, actual email, AI calls, transfers or subscription activations were recorded. These checks do not establish a real customer renewal or a live Hetzner rollout.
