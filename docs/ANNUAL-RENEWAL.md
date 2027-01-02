# Annual agreement dates and renewal planning

After recorded customer handover, the operating-model page adds **Annual agreement and renewal**. Owners record the agreed service-period dates and plan renewal conversations against the existing accepted annual quote. Payment or handover never supplies assumed contract dates.

## Record the annual period

Enter the start date, inclusive end date, renewal-review date and actual agreement reference. The supported annual period is 365 or 366 inclusive calendar days; dates are entered explicitly to cover leap years without silently choosing a contractual anniversary convention. The initial review date must fall within that period. Future agreed periods may be recorded, with a **Before the recorded period** label. Past end dates receive **The recorded period has ended**; neither label establishes whether service is active, expired or terminated.

Saving requires explicit acknowledgement that the owner checked the dates/reference against the agreement. This saves internal information rather than accepting, signing or renewing a contract. Evidence references are text and are not fetched. The original annual price, three-tier catalogue, quote, receipts, pilot outcome, guarantee, referral ledger and customer-health observations are unchanged.

Corrections require a reason and create a new period version. Earlier dates/references and renewal discussions remain in the immutable pilot history. A correction clears the current renewal-review projection so that the revised agreement receives a fresh review. This is visible in the form before saving. A changed linked quote requires explicit term correction rather than silently moving the original period to a different offer.

## Renewal conversations

**Record renewal review** requires an actual discussion date, customer evidence/reference and an explicit reviewed decision:

- **Continue discussion / follow up** requires a following discussion date later than the actual review.
- **Customer does not intend to renew · owner recorded** requires no next date and closes renewal reminders for the recorded period.

Reviews cannot be future dated, precede the period start or move the latest recorded discussion backwards. They may occur after the period ends; the system does not fabricate a renewed contract or churn event. A later explicitly reviewed follow-up can resume reminders after a prior non-renewal observation. Previous decisions remain in history.

The decision is an owner-recorded observation, not a signed renewal contract, customer cancellation notice, service termination, invoice, accepted new quote, transfer or recognized recurring revenue. Customer-success follow-ups remain independent and can continue while the original service is being supported.

## Daily work and consistency

My work adds **Annual renewal planning**. A customer with recorded handover and an accepted annual offer initially receives an unscheduled **Record annual agreement dates** item. Once dates exist, **Review annual renewal** uses the initial review date or the latest following-discussion date. Existing due/upcoming filters and overdue calculations apply. Recorded non-renewal intent removes only that renewal reminder; a new follow-up restores it. Source links open the exact owned pilot.

An inconsistent saved quote link creates an unscheduled **Review changed annual quote link** item, including when an earlier non-renewal decision had closed the reminder. An unavailable/foreign annual quote exposes no foreign details and prevents new writes. Historical Sales workspaces remain read only; internal calendar/discussion records can be maintained without rewriting historical quotes. Reopened handovers, inactive companies and archived projects do not produce active renewal work. Archived records remain readable.

Annual payment/price corrections are shown as financial warnings. Owners may still record real agreed dates or customer discussions while the accepted annual quote remains available. A renewal review cannot resolve a separate payment or handover obligation.

The editor retains fields after failed writes and uses stable retry IDs. **Refresh context, keep my entries** shows the latest saved period/decision for comparison and requires acknowledgement before overwriting it. Unsaved period edits prevent recording a review against different displayed dates; save those changes first. Editing clears earlier review checkboxes. Saving dates preserves an unfinished discussion entry but requires fresh review. While saving, controls are disabled. A successful write with a failed refresh is reported as committed and blocks further writes until refresh. Closed dialogs ignore late results; closing a changed dialog refreshes its pilot card.

## API, storage and deployment

- `GET /api/businesses/:projectId/forge/pilots/:pilotId/annual-term` returns the saved period, renewal decision, quote context, revisions and readiness.
- `POST .../term-save` records or corrects `startsOn`, `endsOn`, `reviewOn`, `agreementReference`, optional initial note / required correction `reason`, and `reviewed` acknowledgement.
- `POST .../renewal-review` records `reviewedOn`, `decision`, `evidence`, the applicable `nextReviewOn`, and `reviewed` acknowledgement.

Every mutation carries the displayed FORGE revision, annual Sales revision and stable request ID. The existing atomic transaction checks company/project scope, both revisions and archive fencing; trusted session identity supplies the author. Identical successful retries do not append another event. A concurrent Sales write cannot authorize stale agreement or discussion data.

The additive `annualTerm` projection uses existing pilot JSON and immutable FORGE events. The pilot dossier labels period versions and renewal reviews; internal JSON exports include the records. The shareable PDF privacy projection is unchanged and does not add agreement-reference or renewal-discussion text. Review internal free text before sharing.

No migration, dependency, provider key, new server configuration, AI request or external communication is introduced. Docker, static packaging and the anonymous demo asset allowlist include the new controller without granting access to company APIs. Deploy through the normal Hetzner update procedure.

## Verification

Full regression: **831 passed, 0 failed, 0 skipped**, approximately 270 seconds. Focused validation passed **35 tests**, including annual-period/renewal behavior, editor safeguards, customer-success compatibility, dossier UI and public-demo isolation. The standalone portfolio/migration suite also passed. Coverage includes leap-year/future/past dates, corrections and retained history, payment independence, non-renewal/reminder closure and resumption, quote mismatches, exact task links, stale/replayed requests, a Sales change immediately before transaction, company scope, archives, historical records and persistence after database restart.

An isolated local browser test used synthetic records only. It saved explicit agreement dates, closed/reopened them, recorded non-renewal intent and verified no matching renewal work, then recorded a later follow-up and verified the restored overdue task with its new date. No browser errors, messages, payments, account changes or contract acceptance were recorded. This is not a real renewal outcome or confirmation of a live Hetzner rollout.
