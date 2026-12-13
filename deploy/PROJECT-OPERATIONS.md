# Action readiness, project usage and optional limits

Open a business overview or wizard stage and choose **Readiness, usage and limits**. This Node/Hetzner feature has three tabs. It is disabled in the public browser simulation and the portable Worker edition.

## Readiness

Checks are specific to research, image/video generation, generated website publication, social publication, and Sales email. Research needs its own model/search configuration and upstream inputs, not Postiz, Resend or a registrar. Publishing a generated website does not require a social account. An existing website remains the destination; it is not offered as a new generated site.

The check reads server configuration and saved project/connection state. It does **not** contact providers, check billing credit, spend a generation credit, buy a domain, publish a post or send email. Saved accounts can be stale: refresh them in Marketing before choosing social destinations. A locally configured action can still fail because of remote permissions, quotas or network availability.

Research Start/Resume performs this local preflight for the selected stage. Missing unrelated integrations do not block it. Existing server-side validation remains authoritative. Marketing still requires prompt/credit consent, exact generated-media approval and campaign activation. Sales still requires delivery activation and approval of the exact recipient and message content. “Review required” never means permission to dispatch automatically.

Setup links lead to the existing [AI](AI.md), [Marketing/Postiz](MARKETING.md) and [Resend](EMAIL.md) instructions. Credentials remain in their existing server/connection settings.

## Usage and cost

- **Reserved request attempts** aggregate all retained PMF/GTM/Marketing runs, pitches and Sales AI jobs. Failed and retried attempts count. Superseded versions remain part of project usage.
- **Recorded tokens** and **outstanding reservations** are separate. Unknown or interrupted request outcomes keep conservative reservations, rather than being assumed free. The retained-run table shows each run's request/token allowance, provider, configured models and status.
- Provider-call metadata is grouped separately by stage, provider and exact model. Duplicate usage log events for one call do not double-count it. Actual returned model identity is used when available. A failure with recorded usage remains part of the estimate.
- No provider prices or free tiers are invented. Enter optional USD input/output rates per million tokens for an exact provider/model, together with a source/reference and its date. History is retained; the latest recorded rate for that exact pair is applied, including to historical calls. This is a **current-rate estimate**, not historical invoice reconstruction. The UI shows the latest 20 rate entries; exports include all retained rates.
- A priced token subtotal can coexist with an unknown full estimate. Missing rates/usage, outstanding reservations, search fees and built-in web-search charges keep full coverage unknown. Cached-token discounts, taxes and account-specific billing adjustments are not calculated. Confirmed invoice totals remain unknown because no invoice import exists.
- Media versions, social dispatch attempts and email attempts are counted separately. Their monetary charge is unknown. Saved domain order quotes are shown in USD, grouped by status and sandbox/live mode. They are quoted commitments, not imported invoices or proof of final billing.

**Export usage and readiness** downloads JSON with measurement time, source rates/dates, allowances, recorded usage and checks. It excludes raw AI payloads, lead/contact lists, encrypted credentials and email message contents. User-entered pricing references should not contain secrets.

## Optional project caps

No new project cap is imposed by default. Blank fields mean no additional project cap; existing per-run/server budgets and provider quotas still apply. You can set:

| Cap | Scope |
| --- | --- |
| AI/search requests | Lifetime sum across retained research, pitch and Sales AI jobs |
| Tokens plus reservations | Recorded tokens plus outstanding conservative reservations across those jobs |
| Media versions requested | Separate conservative count across retained campaign media jobs, including failed, uncertain and cancelled versions |

The request/token predicate is evaluated inside the same database transaction as each existing reservation. Concurrent work and automatic retries therefore share one project allowance; changing an input version does not reset it. The cap applies before request dispatch, while existing actual-usage settlement can still record usage after a pause. A provider can report more usage than its reservation estimate; subsequent reservations are then blocked. A token cap is not a guaranteed dollar limit or a monthly invoice cap.

Media queue admission checks the project cap atomically with the campaign mutation, and workers recheck it before generation and before the provider dispatch callback. Lowering a cap below queued demand holds that work conservatively. Repeating the same accepted generation request keeps its identifier and does not consume a second slot. Raising the cap does not regenerate failed media; request a reviewed version explicitly.

Changing caps never approves media, publication, a domain purchase or email delivery. **Existing eligible automatic retries can use a raised allowance at their next scheduled check.** Calls already admitted/in flight are not cancelled by changing a cap. The existing email daily limit and per-purchase registrar budget remain separate.

The UI cannot release an unknown reservation or erase incurred usage. Check the provider/logs before deciding how much additional allowance to authorize. Archived projects retain readable usage and disable settings writes.

## Persistence and API

Migration `0021_project_operations` adds `project_limits`, `project_price_rates` and project usage indexes. SQLite applies it additively at startup. Existing jobs, checkpoints, PDFs, sessions and approvals are preserved. Both new tables are company/project scoped and cascade on project deletion.

Authenticated endpoints below `/api/businesses/:id`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/operations` | Local readiness and usage overview |
| GET | `/operations/export` | JSON export |
| PUT | `/operations/limits` | `requestLimit`, `tokenLimit`, `mediaLimit` (positive integers or null), `expectedRevision` |
| POST | `/operations/rates` | `provider`, `model`, `inputUsdPerMillion`, `outputUsdPerMillion`, `source`, `asOf` (YYYY-MM-DD) |

Limits use an independent revision: absent settings begin at revision 0. Stale updates return 409. The authenticated host supplies actor identity; callers cannot forge it in a request body. Cross-company and stale-session scope restrictions apply to reads and writes.

Validation: [second package verification](../docs/OPERATIONS-VALIDATION.md).
