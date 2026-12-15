# BE-009 / BE-010 implementation verification

15 December 2026, Europe/Belgrade.

This package implements a versioned business thesis and a manual claim/evidence registry, plus captured thesis provenance for new generation. Existing long-running jobs, checkpoints, documents, quotes and external approvals retain their original behavior. Actual source truth, customer demand and a live provider's output quality are not established by these tests.

## Automated evidence

The final full Node suite passed **621 tests, zero failures**, with four concurrent test processes. The standalone portfolio regression also passed. An earlier fully parallel run hit one Windows/Bash timeout in the unchanged Munito configuration test; its isolated recheck and the complete final run passed. A final focused four-test generation check also passed after strengthening the assertion that a corrected claim cannot change a paused run's captured claim version.

- `tests/project-knowledge.test.mjs`: reading creates no records or provider work; duplicate request replay; concurrent revisions; server-supplied attribution; immutable thesis, claim and evidence history; supporting/opposing relationships, risks and decision notes; source-kind requirements; unsafe reference scheme rejection; exact company/project ownership; read-only archives; SQLite reopen and project-only cascade deletion.
- `tests/knowledge-generation.test.mjs`: a failed research run resumes with its original captured thesis after a thesis change, with the same accepted checkpoint and run ID. A pre-upgrade run without context does not acquire a new thesis on resume. Queued pitches and Sales drafts preserve their request-time snapshot; Sales input and commercial checks still apply.
- `tests/live-pmf.test.mjs`: the captured context reaches actual PMF research, plan and independent agent prompt construction using a controlled model implementation.
- `tests/process-e2e.test.mjs`: controlled complete workflows for 1 and 7 plans and an existing website. PMF captures v1; newly started GTM and Marketing capture v2; campaigns inherit v2; later Sales model input uses v2. Existing approval, publication, enquiry, quote, receipt and isolated restore assertions remain in the scenario.
- `tests/saas.test.mjs`: anonymous knowledge export is rejected; same project IDs in two companies retain separate theses; a member can read their own company's thesis; stale company scope cannot write; a foreign thesis cannot be used by a claim.
- `tests/project-knowledge-ui.test.cjs` and `tests/server-client.test.cjs`: escaped submitted content, explicit unverified origins, opposing evidence, unknown historical provenance, project deep links, unavailable demo/unsaved-project behavior and ignored late responses after leaving a route.
- Existing migration parity/repeatability and upgrade-preservation checks cover the additive schema alongside retained sessions, active jobs, scores and PDF bytes. Existing backup inspection tests run with counts for the new tables.

## Browser evidence

The local SaaS check used the explicitly labelled **Controlled comparative UI fixture**, with no live provider credentials or outbound services. Through the UI it saved thesis v1, recorded synthetic opposing evidence, saved a founder-input claim, corrected it to a model estimate as claim v2 and read both versions. It then saved thesis v2 with a different buyer. The earlier claim continued to display thesis v1 instead of being relabelled.

The downloaded knowledge JSON was inspected and contained two thesis versions, two claim versions with their distinct origin types, and the evidence record. Desktop and 390 CSS-pixel layouts were inspected; document content width matched its client width on mobile, without horizontal overflow. The public demo showed the server-only notice and no company knowledge.

The checks used controlled inputs and substituted model/social/email clients. No real AI request, publication, purchase, email, production database restore or Hetzner deployment was performed in this package. Live rollout is separate from committing the code.

See [user and operator instructions](../deploy/PROJECT-KNOWLEDGE.md).
