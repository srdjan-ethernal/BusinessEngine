# Paid-pilot inbox in My work

My work now projects saved FORGE commercial obligations alongside CRM tasks, Marketing enquiries, Sales drafts and decision reviews. There is no second task ledger: each read derives actions from the current pilot record. Resolving an obligation in Operating model removes its corresponding work item on refresh.

## Work types

| Filter | Saved state | Next action |
| --- | --- | --- |
| Paid-pilot delivery | Draft / offered | Review scope and criteria, prepare an offer or follow up on an unpaid offer |
| Paid-pilot delivery | Paid | Confirm and record actual delivery on the agreed start date |
| Paid-pilot delivery | Active | Assess every agreed criterion when delivery ends |
| Guarantees & refunds | Claim open | Human review of the claim; a received claim does not establish a failed criterion |
| Guarantees & refunds | Refund due | Complete the full gross-price refund externally, then record its reference |
| Guarantees & refunds | Passed | Review guarantee closure on the day after the last assessment/claim day |
| Referral payouts | Closed, fully paid, linked partner, no refund/claim/payout | Review the eligible 50% gross-pilot payout and record an actual completed transfer |
| Annual offers | Closed, no refund, no annual offer yet | Review one of the three frozen annual tiers and create the separate offer draft |

Open claims and refund obligations have an **Urgent review** label and sort first. Other work retains its existing date ordering. Urgency is separate from overdue status: FORGE does not invent a contractual refund deadline. Delivery and guarantee dates use Europe/Belgrade, matching the pilot ledger. Upcoming assessments and closures appear when **Include upcoming** is selected.

Pilot work is shared, unassigned company work, so it is included in both **Mine and unassigned** and **All visible team work**. Existing CRM private-content and assignment filters remain intact. A project filter, pagination and totals apply to all work types, including the new urgent count. Different companies, inactive companies and archived projects cannot appear in the active inbox. Restoring a project restores its pending ledger-derived work. Replacing an upstream Marketing run does not erase an existing contractual obligation.

Each action links to `#forge/:projectId/pilots/:pilotId`. The owner-scoped Operating model snapshot supplies the selected pilot, shown once near the top before the long model registry. Reload preserves the selection. A missing or foreign pilot ID displays an unavailable message without searching another project. Existing mutation review, revision and archive checks continue to apply.

Reading My work sends no email, starts no AI/media job and transfers no money. An accepted offer is not treated as proof of payment; a closed pilot is not automatic subscription activation. Recorded receipts, refunds and partner payouts remain owner-recorded evidence of transfers made elsewhere.

No schema migration, dependency or new credential is required. Update the Node/Hetzner application normally to enable the feature.

## Verification

Final full regression: **738 passed, 0 failed, 0 skipped**, approximately 247 seconds. The standalone portfolio/migration regression also passed. The existing parallel-research integration fixture now gives its API the same fixed clock as its mock provider/runtime, so changing the calendar year cannot turn a synthetic query assertion into a misleading network pause. Provider failure progress is included in that test's assertion message.

Automated coverage exercises the real pilot state transitions, guarantee deadline boundaries in Belgrade, claim versus failed-criterion handling, eligibility parity with the existing commission calculation, removal after completion, company/project filters, inactive companies, archive/restore, unchanged contractual work after Marketing replacement and stable pagination of 55 actions. Reading the inbox leaves SQLite's change count unchanged. UI tests cover escaping, urgent labels, exact pilot selection, unavailable links and public-demo isolation.

Browser verification used an isolated local database with explicitly synthetic records and the production application: urgent ordering, guarantee filtering, the exact source link, selection after reload and one selected-pilot card all worked. No browser errors were recorded. The database was reopened by the local server after fixture preparation, retaining the pilot records. No external AI, email, publication, payment, refund or payout was performed. This is application verification, not a real commercial outcome or a Hetzner rollout.
