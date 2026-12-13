# BE-005 / BE-006 implementation verification

13 December 2026, Europe/Belgrade.

BE-005 adds locally checked, action-specific readiness and research Start/Resume preflight. BE-006 adds retained project usage, per-run allowances, sourced manual token estimates, JSON export and optional shared request/token/media caps. Provider invoice reconciliation, account-specific pricing/discounts and a guaranteed money-denominated cap are not claimed.

Validation evidence:

- Full Node suite: **593 passed, zero failed**, plus the standalone portfolio regression script. Focused operations/UI/SaaS tests also passed after the final run-detail/rate-history display refinement. Prepared migration/schema parity and repeatability passed after adding project usage indexes.
- Research remains locally ready without Postiz or Resend. Missing upstream inputs and archived state block the appropriate actions. Reading checks creates no request reservations.
- A failed or unavailable frontend research preflight starts no job; an unrelated email/social blocker does not block ready research.
- An actual runtime reservation hook stops at a project cap, preserves its accepted checkpoint, and cannot exceed the cap through either manual resume or a scheduled 20-minute retry. Raising the allowance permits continuation from the saved checkpoint.
- Concurrent reservations admit only the allowance that fits. Superseded research usage and unknown outstanding reservations still count.
- Two concurrent pitch jobs share the allowance with earlier research; only one is admitted when one slot remains. Raising the allowance allows a newly requested pitch version without replacing the ready document.
- Sales drafts share the same project cap with research. A blocked draft creates no quote or provider request event. A later reviewed request can run after an allowance change.
- Media generation admits one version under a one-version cap, preserves duplicate request identity and refuses a second request. Lowering a cap while two versions are queued prevents provider generation. Existing review and publishing tests continue to pass.
- Exact model pricing retains source, source date and version history. Duplicate usage events are deduplicated. Built-in search fees, Tavily credits, missing usage and absent invoice data remain unpriced/unknown rather than zero billed cost.
- Limits survive SQLite reopen; stale revisions, forged actors, invalid input and archived writes are rejected. SaaS HTTP tests cover anonymous access and a stale company scope.
- Controlled complete workflows cover new and existing websites with the real orchestration and substituted providers. The new readiness query reads the actual Marketing and email services in those scenarios.
- Local browser QA confirmed all three tabs, persisted limits after reload, a saved synthetic rate/reference and successful JSON download. Inspection of the downloaded file confirmed the saved values. No real tariff, generation credit, publication or email was used by this check.
- Mobile layout at 390 CSS pixels remained readable without document horizontal overflow. Public demo assets remain available with server-only controls disabled.

The existing real-provider pilot and Hetzner deployment limitations from [the first package](PILOT-VALIDATION.md) still apply. These tests establish application behavior; they do not verify live quota, prices, billing invoices or model output quality.
