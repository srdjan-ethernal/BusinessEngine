# Customer success reviews

The operating-model page adds **Customer success reviews** after a recorded annual customer handover. The workspace follows actual customer outcomes, risks and next actions after delivery. It does not infer a successful deployment, contract renewal, payment or retained subscription from the handover or a positive review.

## Customer workflow

Before the first review, the customer has no assumed health status or outcome. My work creates an unscheduled first-review item. **Save review plan** records a date and an agenda without recording a completed review. Past dates are allowed for honest overdue work; a plan cannot precede handover or be on/before the latest completed review.

**Record customer review** requires the actual review date, an explicitly chosen **Healthy**, **At risk** or **Blocked** status, an observed outcome, evidence, next action, following review date and explicit owner acknowledgement. Each text field requires at least ten characters. Actual reviews cannot be future dated, precede handover or move the latest observation backwards. Same-day additional observations are allowed; the following review must be later than the completed review. Dates use the existing Europe/Belgrade server convention.

The latest observation is shown with its actual date, trusted author and recording time. The annual pilot card shows the recorded health and next date. Scheduling does not silently reset a risky customer to healthy. A later review adds a new immutable event and replaces only the latest projection; earlier measurements and observations remain in the pilot dossier history. Up to 200 completed reviews can be retained per pilot through this workflow; planning and pauses remain available at that limit.

**Pause customer reviews** requires a reason and removes reminders without deleting observations. A new plan or explicitly recorded review resumes them. Pausing reminders does not terminate service or change contract terms. Unsaved entries are held only in the open editor. Saving a plan preserves an unfinished observation in the separate review form; explicitly review it again before recording it.

## Daily work and readiness

My work includes a **Customer success reviews** filter. Its items use the saved next-review date, respect upcoming/overdue filtering and link to the exact owned pilot. At-risk and blocked observations label the task **Review customer risk** and carry the saved next action. These are ordinary customer follow-ups; they do not inflate urgent guarantee/refund counts. Paused reviews, reopened handovers, inactive companies and archived projects do not create active customer-success tasks.

Reopening onboarding preserves the customer review history but makes it read only until handover is recorded again. An unavailable or mismatched annual quote also blocks edits and does not expose foreign quote details. Historical Sales workspaces retain their existing read-only restrictions; internal customer reviews do not edit those workspaces.

An annual receipt correction or changed price remains an explicit financial warning. Users may still record actual customer observations while the scoped annual quote is available. That review cannot resolve the separate payment/onboarding obligation. Pilot terms, criteria, refunds, referral eligibility, quotations and receipt amounts remain untouched by customer-success writes.

There are no external AI calls, fetched evidence URLs, emails, messages, account grants, deployments, renewals or financial transfers in this module. Health and evidence are owner-recorded observations, not independent verification. The existing shareable PDF projection is unchanged; customer review notes appear in the internal dossier history and JSON exports. Review free-text contents before sharing internal data.

## API, storage and concurrent changes

- `GET /api/businesses/:projectId/forge/pilots/:pilotId/customer-success` reads the scoped current review, schedule, handover, annual quote and FORGE/Sales revisions.
- `POST .../success-schedule` records `nextReviewOn` and agenda `notes`.
- `POST .../success-review` records the actual date, health, outcome, evidence, next action, following date and explicit `reviewed` acknowledgement.
- `POST .../success-pause` records the pause reason.

Mutations require a stable request ID, expected FORGE revision and displayed annual Sales revision. The existing transaction rechecks both revisions, project/company scope and archive fence. A successful identical retry does not add another review/event. Client-supplied authors and unsupported fields are rejected. Reads create no event or stored task.

Failed requests preserve local fields and stable retry identity. **Refresh context, keep my entries** displays the latest saved review/schedule alongside retained input and requires comparison before use. Editing observation fields clears the prior review checkbox. While saving, inputs are disabled. If the write succeeds but refresh fails, the UI reports the committed change and requires a refresh before another write. Closed editors ignore late responses, and closing a changed editor refreshes the parent pilot card.

The additive `customerSuccess` projection lives in existing pilot JSON; existing immutable FORGE events hold its history. No migration, dependency, provider credential or new server setting is required. Docker, static asset packaging and the anonymous demo allowlist include the controller without exposing company API access. Deploy using the normal Hetzner update process.

## Verification

Full regression: **810 passed, 0 failed, 0 skipped**, approximately 614 seconds. After the final scheduling-date refinement, focused verification passed **28 checks, 0 failed, 0 skipped**, covering customer success, its editor, onboarding compatibility and Docker assets. The standalone portfolio/migration suite also passed.

Automated coverage checks readiness, exact input/date/evidence rules, truthful initial state, deadlines, overdue tasks, risky-customer actions, pause/resume, unchanged financial/pilot records, previous review history, rejected stale/replayed writes, a Sales mutation immediately before the transaction, company isolation, archives, reopened handovers, unavailable/historical Sales sources, persistence after restart and escaped UI content.

An isolated local browser workflow recorded an explicitly reviewed synthetic **At risk** observation, closed/reopened it with the content intact, paused reminders and verified zero matching My work items, then saved a new plan and verified that the overdue risk follow-up returned with its next action. No browser errors or external communications were recorded. Browser automation encountered transient connection/action timeouts; inspecting the visible state and completing the form by keyboard established the saved result without duplicate review entries. This was synthetic local verification, not a real customer outcome or deployment to Hetzner.
