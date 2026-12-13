# First development package: implementation and validation

Date: 13 December 2026, Europe/Belgrade.

| Task | Delivered | Evidence / limit |
| --- | --- | --- |
| BE-001 | Expanded complete workflow verification for generated and existing websites | Controlled integration scenarios below. A real-provider/server pilot remains outstanding. |
| BE-007 | Persistent user observations, actual stage transitions, source/purpose classification and JSON export | Idempotency, restarts, counters, archive restrictions and company-isolation tests. |
| BE-002 | Contextual next action in business overview and wizard | Brief, running, paused, Marketing review, Sales, completion and archive states; project/stage deep links. |
| BE-003 | Task activity/checkpoint metadata and retry context | Saved-task counters retained; inactivity wording does not invent a failed request; 20-minute retry behavior retained. |
| BE-004 | Read accepted checkpoints and validated PDFs before stage completion | No AI work on reads, obsolete-run rejection, owner checks, pagination and draft labels. |
| BE-024 | Preparation/evidence terminology | First-stage labels and context separate model assessments, assumptions, simulation and owner-recorded commercial outcomes. Historical artifacts and scores are not rewritten. |

## Controlled end-to-end cases

`tests/process-e2e.test.mjs` uses the actual orchestration, database, GTM/Marketing/Sales services, approval rules and signed reply handling with deterministic external-service substitutes. It makes no paid model, search, publishing or email request.

| Case | Inputs and candidate counts | Verified result |
| --- | --- | --- |
| New site, one idea | Robotics inspection pilot, Europe, two selected roles, one plan; 1 → 1 → 1 → 1 | Prepared site published only on explicit action; consented enquiry reviewed; Marketing finalized; Sales draft offer and four follow-ups saved; explicit recipient approval required; one offer and one follow-up accepted by the email substitute; signed buyer reply stops the sequence; accepted offer and a partial €2,000 receipt remain distinct. |
| New site, seven ideas | Same brief and panel; 7 → 4 → 2 → 1 | Candidate identity, catalogue and prices survive transitions; measured selection uses the reviewed enquiry; repeating draft processing creates no duplicate opportunity or AI job. |
| Existing website, one idea | Same brief with `https://factory.example.org/`; 1 → 1 → 1 → 1 | Existing destination retained; generated publication rejected; embeddable enquiry form accepts a request from the site's origin; enquiry moves into the same Sales/approval/reply/receipt flow. |

Each scenario records and exports a useful-result observation and the stage timeline. No external publishing occurs merely because an AI package is prepared. No email is sent before project activation and recipient/content review. Production lead contact data is not used by these fixtures.

The automated cases measure correctness, not customer value or realistic service duration. Their runtime is reported by the test runner and is machine-dependent. Recorded token/usage counters in substitutes are test inputs, not provider billing. External spend for these tests is zero; actual server duration, quotas, model quality and invoice cost remain unmeasured. Manual developer debugging during this implementation is not presented as customer pilot effort.

## Persistence and access checks

- Pilot observations survive a SQLite close/reopen; duplicate submissions retain one ID, including when the project's provider state subsequently changes.
- Actual first start is measured after project creation, without using the creation time of pre-created job rows. Pause/resume duplicates do not add fake transitions.
- Company-scoped HTTP tests cover identical project IDs in two companies, authenticated actor attribution, missing sessions and a stale company scope. New exports remain isolated.
- Reading accepted work while a job is paused does not invoke generation. Raw search and recovery/draft keys are excluded. Superseded runs cannot expose PDFs through the new endpoint. Completed-publication checks stay unchanged.
- Existing suites cover checkpoint reuse after failure, cancellation fences, retained PDFs, account/session persistence, public form restrictions, email approvals and automatic retry recovery.
- Prepared SQLite/Drizzle migrations are compared for schema parity and repeatability, preserving historical documents and foreign keys.
- UI tests cover context-sensitive actions, content escaping, retry wording, simulation controls, and dialogs surviving background rerenders or closing during a read.

Local browser verification covers SaaS sign-in, project creation, observation save, project overview, saved-work browsing and public simulation, with responsive layout checks. These are local test projects, not live customer evidence.

## Recorded verification results

- Complete Node test suite: **579 passed, 0 failed** (173.15 seconds on this workstation), plus the standalone portfolio/migration regression script.
- Subsequent evidence-label and Sales next-action refinements: focused UI tests passed; the public-demo/server-client subset also passed (14 tests).
- Desktop browser: sign-in, project creation, observation persistence, overview and accepted-checkpoint read succeeded. A raw search checkpoint was absent from the list.
- Mobile browser at 390 CSS pixels: overview and saved draft remained readable; measured document content width matched its viewport width (no horizontal overflow). Public demo server-only controls were disabled.

## Outstanding real-provider validation

BE-001's real pilot acceptance criterion is not claimed complete. This environment has no usable SSH connection to the Hetzner server and no configured live-provider credentials for the local checks. After deploying, use one genuine pilot brief and a small selected panel; run both website variants and export pilot measurements together with the project's existing usage records. Record manual assistance, actual request time/usage, useful findings and failures. Re-login and restart the server once to verify the deployed persistence/recovery path. Judge source quality and actual usefulness manually; passing deterministic tests cannot establish either.

The Node/Hetzner edition runs directly without a frontend build. The older portable Worker build command currently requires an absent `.openai/hosting.json` manifest; its attempted build fails at that prerequisite. No hosted Worker release or Hetzner deployment is claimed by this change.

Instructions: [pilot measurements](../deploy/PILOT.md), [SaaS upgrade](../deploy/SAAS.md), [AI logging](../deploy/AI-LOGS.md).
