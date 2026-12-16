# My work and the decision log

Deploy through the normal Hetzner updater. No additional service, provider key or package is required. Startup applies the new SQLite schema; prepared migrations use `0026_project_decisions.sql`. Existing projects, research, source reviews, CRM records, quotations and sending approvals are retained.

## My work

Open **My work** in the sidebar, or the project-specific button in the business overview. The view combines saved records across the active company:

- Planned CRM actions, including private actions visible only to their relationship owner.
- CRM follow-ups calculated from recorded outreach dates and project follow-up intervals. Opted-out contacts and archived contacts/accounts are excluded.
- Current Marketing enquiries awaiting qualification.
- Current Sales quotation/message drafts awaiting review and scheduled Sales follow-ups.
- Proposed decisions, decisions with a scheduled review date, and decisions needing review after their linked context changes.

The default is **Mine and unassigned → Due now and unscheduled**. Use **All visible team work** to include other members' shared assignments; this never reveals their private CRM records. **Include upcoming** shows future dates. Filters also support project and work type. There are 50 items per page, with counts for the applied filters. Date boundaries use Europe/Belgrade, matching the current CRM default.

**Open item** opens the CRM record, the selected Marketing campaign/enquiry, the relevant Sales workspace section, or the decision's history. An enquiry outside the normal latest-200 list can still be opened by its exact scoped reference. Archived projects and obsolete Marketing/Sales inputs are excluded. Project deactivation continues to use the existing SaaS access controls.

This is a live read-only list: opening or refreshing it does not start research, AI generation, publication or delivery. Complete/edit the underlying action in its existing workspace. Items disappear or move when their source records change; there is no separate inbox state to become inconsistent.

## Decision log — BE-014

Open a project, then **Thesis and evidence → Decision log**, or the **Decision log** button in the project overview. Create a business thesis first.

Record:

1. A decision title and the question to resolve.
2. Two to eight alternatives and, for a decided record, the selected alternative.
3. Reasoning/trade-offs, risks/unknowns and the next action.
4. An optional active company member responsible for the action and a review date.
5. Exact claim versions, supporting/opposing/context evidence links and related saved outputs.
6. Why this version was recorded or corrected.

States are **Proposed**, **Decided** and **Withdrawn**. Corrections append a new version. Each version keeps the thesis, linked claim versions, bounded evidence text/limitations, evidence assessments and output references used at that time, with the authenticated actor and timestamp. Changing today's context does not rewrite the earlier choice or captured evidence.

If the current thesis, a linked claim version or its linked evidence assessment changes, the list marks the decision **Context needs review**, and My work surfaces it even before a future review date. Record a new version after reviewing the change. Withdrawn decisions keep their history and stop appearing as actionable work.

**Read / history** shows the saved versions and **Download decision history** exports their JSON. The existing knowledge export also includes the latest decision records; each decision has a dedicated complete-history export. Archived projects remain readable and reject new versions. Decision records do not change stage selection, catalogue prices, budgets or external approvals, and do not initiate any sending/publishing action.

The first release retains up to 200 decisions per project and 100 versions per decision, with up to 12 linked claims, evidence records and outputs per version. These bounds limit snapshot size while preserving existing history.

## Operator notes

New records live in `project_decisions` and `project_decision_versions` and are included in backup structure inspection. They cascade only with their owning project. Decisions use the existing project-knowledge revision and idempotency guard, so concurrent writers cannot silently overwrite one another.

My work uses the same current-campaign predicate as Marketing and the existing active-workspace predicate from Sales. Its endpoint is `GET /api/my-work`, with server-trusted company/user identity and validated filters. The browser public demo displays an unavailable-workspace explanation and does not read company tasks or decisions.
