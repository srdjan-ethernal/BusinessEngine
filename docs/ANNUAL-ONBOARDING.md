# Annual customer onboarding

Every pilot with a linked annual offer now has a **Customer onboarding** action in the operating-model page. This is an internal delivery checklist, separate from the pilot outcome, annual payment ledger and actual subscription activation.

## Checklist and handover

The five steps cover annual scope and limits, customer workspace/access, customer data rights, domain-model evaluation, and customer handover/support. Each step has **To do**, **Blocked** or **Done · owner recorded**, an optional due date, and evidence or blocker details. Blocked and done steps require at least ten characters of evidence; these entries do not independently verify access, ownership or model performance. References are saved as text and never fetched.

Preparation can be saved before annual acceptance/payment. Saving does not change the quote, receipts, pilot guarantee, refund obligations or referral eligibility. The checklist persists across restart and can be resumed after closing the editor. The annual card shows the saved completion count or recorded handover date.

**Record customer handover** is a separate reviewed action. It requires all five saved steps to be done, explicit acknowledgement, a valid actual date no later than the server's current date, and an accepted annual quotation with full recorded receipts at the frozen tier price. Unsaved edits disable handover and clear the review checkbox. Save them first and review the saved version. Service dates, renewal dates and activation are not inferred.

Once recorded, the checklist becomes read only. **Reopen onboarding for correction** requires a reason. It removes the current handover marker while retaining earlier handover/checklist snapshots in the pilot event history. Users can correct entries and explicitly review a new handover later. A later receipt void or price inconsistency flags the saved handover for review instead of silently erasing it.

No account, permission, customer deployment, model training, email, payment or subscription is executed by this feature. Users record work actually performed elsewhere. Opening or saving the checklist does not invoke AI or a provider.

## Daily work and history

My work adds a **Customer onboarding** filter. A fully recorded accepted annual offer creates an unscheduled preparation item even before the checklist starts. A saved preparation checklist also creates work while its annual offer is draft/accepted. The earliest due date among unfinished steps supplies its task date; finished steps' old dates are ignored. All-done preparation still needs the separate handover review.

A recorded handover removes the preparation item. Reopening it restores the task. Later financial inconsistencies produce an unscheduled **Review recorded customer handover** item. Rejecting/cancelling an unconverted annual offer removes preparation work while preserving the checklist. Company scope, inactive-company filtering and project archives follow the existing My work rules. Source links open the exact owned pilot. Historical Sales workspaces remain read only; recording internal onboarding does not edit those Sales records.

The pilot dossier labels checklist saves, handovers and reopenings in its event history. The internal JSON exports contain the saved checklist and event snapshots. The existing shareable PDF privacy projection remains unchanged and does not add onboarding access/data-rights evidence. Review all free text before sharing internal exports.

## API, consistency and deployment

- `GET /api/businesses/:projectId/forge/pilots/:pilotId/onboarding` returns the checklist, scoped annual quote, FORGE/Sales revisions and current action readiness.
- `POST .../onboarding-save` saves the exact five step IDs with status, due date and evidence.
- `POST .../onboarding-handover` records the reviewed handover and actual date.
- `POST .../onboarding-reopen` records the correction reason and reopens preparation.

Writes carry a stable request ID, displayed FORGE revision and `expectedSalesRevision`. The existing atomic transaction rechecks both ledgers, company/project identity and archive fence before saving an immutable event. A changed annual quote/payment or concurrent FORGE save cannot authorize a stale handover. Trusted session identity supplies the author; clients cannot supply an author field. Identical successful replays create no duplicate event.

Failures preserve editor input. **Refresh context, keep my entries** compares kept local entries with the latest saved checklist and requires acknowledgement before overwriting it. A successful mutation followed by a failed refresh is reported as saved. Closed dialogs ignore late results. Closing a changed editor refreshes the parent pilot card.

Storage is additive `annualOnboarding` data in the existing pilot JSON plus existing immutable events. No migration, dependency, provider key or new configuration is needed. Docker, asset packaging and the anonymous demo asset allowlist include the frontend controller; anonymous visitors do not gain company API access. Deploy through the normal Hetzner update process.

## Verification

Full regression: **791 passed, 0 failed, 0 skipped**. The final rejected-offer refinement and added regression passed **16 focused onboarding/UI/Docker checks**. The standalone portfolio/migration suite passed. Automated checks cover exact checklist validation, evidence/dates, partial preparation, payment gates, explicit review, corrections, stale/replayed writes, a Sales write immediately before transaction, company isolation, archive fencing, historical Sales records, unavailable quotes and database restart persistence.

An isolated local browser test used only synthetic records. It saved a blocked step with a due date, closed/reopened the editor, completed and saved all five steps, explicitly recorded handover, verified zero matching My work items, reopened with a reason and verified that the work item returned. No browser errors, external AI requests, publications, emails, account grants or money transfers were recorded. This is not a real customer handover or confirmation of deployment to Hetzner.
