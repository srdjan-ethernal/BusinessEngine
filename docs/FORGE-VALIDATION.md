# FORGE operating-model validation

This delivery implements the [current FORGE operating model](FORGE-OPERATING-MODEL.md), including the final default funnel of **10 research proposals → 6 GTM candidates → 4 LinkedIn tests → 2 Sales finalists**. One founder idea remains one throughout. Historical projects retain their original saved funnel and evidence.

## Automated results

- Full regression: `node --test --test-concurrency=4 --test-timeout=120000 tests/*.test.mjs tests/*.test.cjs` — **718 passed, 0 failed, 0 skipped**, approximately 210 seconds.
- After the final financial-display correction, focused regression: `node --test tests/forge-financial-ui.test.cjs tests/forge-funnel.test.mjs tests/forge-ui.test.cjs tests/project-parameters-ui.test.cjs tests/live-ui.test.cjs tests/server-client.test.cjs` — **35 passed, 0 failed**. The new cash-uncertainty test is additional to the full suite above. Unmodeled cash ROI/payback remain null in exports and display as unknown rather than a computed loss.
- Standalone portfolio checks passed. Migration/schema parity, additive migration replay, Docker asset coverage and existing backup contracts passed in the full regression.

Coverage exercises strict business-model schemas, real orchestration with synthetic provider fixtures for ten plans and 220 role reviews, the 6/4/2 continuation, count and panel changes, single-idea handling, legacy compatibility, company/project isolation, archived write fencing, request replays and conflicting revisions. Pilot checks cover frozen terms and evidence, accepted quotes, full payment records, agreed start dates, criterion assessments, guarantee claims/resolution, full refunds, referral eligibility and duplicate payout prevention, and separate annual quote acceptance/receipts.

Marketing checks exercise LinkedIn-only dispatch, required explainer scripts and videos, exact content/media approvals and invalidation, B2B company capture, privacy and mocked provider publication. UI checks cover escaped submitted content, public demo isolation, stale-response guards, legacy-project cloning and actual frontend-to-SQLite execution through all four stages.

## Other completed checks

The six-page brochure was regenerated. Rendered cover, pilot and referral pages were visually inspected; the final cover was inspected again after the funnel update. Existing FORGE YouTube and Facebook publication automations were paused; LinkedIn remains scheduled with the new operating-model and reviewed-explainer instructions. No post was published as part of validation.

## Boundaries

Provider fixtures and commercial examples are synthetic. These tests do not independently certify model/data ownership, legal terms, customer outcomes or external account configuration. Proprietary-model readiness is based on recorded owner evidence; the application does not train or host the model. Payment, refund and referral-payout actions record transfers completed elsewhere; they do not move money. Annual offers do not enable automatic subscription billing or renewal.

Manual browser acceptance of the complete new UI, a live paid-pilot transaction and deployment to the Hetzner server were not performed in this delivery. Previously accepted remote scheduled posts were not recalled. Deployment and those live checks remain separate operational work.
