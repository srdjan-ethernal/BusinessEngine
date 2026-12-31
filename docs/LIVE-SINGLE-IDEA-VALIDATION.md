# Single-idea live verification and updated demo

The verification project is **FORGE live verification — AI procurement assistant**, ID `business-myc0he8r-fepwx0`, in the existing Ethernal workspace on the user's Hetzner server. Its brief contains only synthetic test context, one idea, Europe, the new FORGE policy and all 22 review roles. No real customer data, publication or outbound email is part of the test.

## Confirmed on the live server

- Existing account sign-in succeeded in Chrome. Existing company projects and their archived state were readable.
- A new one-idea project was written and read again through authenticated requests. The FORGE registry endpoint also read successfully, with no actual model evidence registered.
- Gemini and Tavily completed all eight public-source research areas. Real requests, responses, usage and checkpoints were visible in the private AI communication log.
- The initial complete plan response passed the response schema but exceeded the old 12,000-byte compact-plan limit: **12,157 bytes**. It included the newly required operating-model fields. A later response completed without restarting research. The corrective code gives FORGE plans a bounded **32,000-byte** allowance, retains the legacy 12,000-byte limit, and makes the generation prompt explicit. The regression exercises an expanded valid plan, its reused checkpoint and unchanged rejection of oversized legacy plans.
- PMF completed one plan, proposal research, all 22 document sections, a saved **25-page** analysis and **22 actual Gemini role assessments**. Fresh authenticated reads returned the report and all 22 saved ratings with provider/model attribution.
- GTM completed its proposal research, plan and all **22 actual Gemini role assessments**. Provider capacity and rate limits caused resumable pauses; no synthetic replacement was used.
- Marketing generated the website/campaign package and saved **14 of 22** actual role assessments before another Gemini capacity pause. Its remaining assessments and commercial follow-through are not yet verified. Real Sales requires finalized Marketing measurements; actual publishing/pilot sales also retain model-evidence and approval requirements. Attempting to start Sales before completing Marketing correctly returned **409: Complete the previous stage before continuing**; it did not fabricate a successful Sales stage.

## Demo corrections

Fresh FORGE simulations now generate B2B domain-AI proposals with planned proprietary RAG, explicit rights/evaluation requirements, a criteria-backed paid pilot, exactly three annual tiers and the 50% gross-pilot referral rule. Counts remain 10 → 6 → 4 → 2, or one throughout. Legacy projects keep their own simulation semantics.

Marketing shows LinkedIn caption/storyboard previews, exact-media review requirements and B2B enquiry metrics. The storyboard is labelled as text; it does not claim that a playable video exists. Sales shows separate synthetic gross receipts, full refunds, net pilot receipts, closed/open/refunded pilots and eligible referral share. Annual offers are separate from actual receipts. No cash ROI/payback or preorder revenue is invented from these examples.

The public operating-model route includes an interactive, browser-only pilot lifecycle and a failed-criteria/full-refund branch. Scenario progress survives reload. A refund makes referral eligibility zero and blocks annual conversion in the example. Exports identify synthetic data. No company API, real attestation, posting, email or transfer is performed by these controls.

Visitors with older cached demo examples can explicitly **Add current FORGE examples**. New copies receive separate IDs; previous examples and visitor drafts remain untouched. Repeating the action does not duplicate the examples. This action is unavailable in private/company workspaces.

The browser and portable server simulator now agree on Sales ordering when continuing through saved previous-stage results: Sales uses its own score rather than the Marketing score. Tests walk all four actual simulation stages for both one and ten ideas, validate the operating-model schema, compare browser/server outputs, inspect UI and exports, and preserve historical compatibility.

## Verification and deployment boundaries

The corrected demo was exercised in a local browser: Sales results, the operating-model walkthrough, payment example, refund branch, refresh persistence and LinkedIn-only Marketing preview. No browser errors were recorded in those checks. Automated portfolio checks passed.

Full regression: `node --test --test-concurrency=4 --test-timeout=120000 tests/*.test.mjs tests/*.test.cjs` — **722 passed, 0 failed, 0 skipped** (approximately 148 seconds). After strengthening the same storage-limit regression with an oversized FORGE rejection, the focused PMF/financial tests passed **18/18**. After adding the cached-demo restoration action and its additional test, the final focused demo/parameters/live-UI/financial tests passed **28/28**. The standalone `node tests/portfolio.cjs` checks also passed again. All automatic provider/financial fixtures in these tests remain synthetic; the actual live verification above is separate evidence.

No real proprietary model has been built or owner-attested for this test. Actual publication and paid-pilot sales retain their evidence and approval gates. Payment/refund/referral transfers are not made by this application. The server still requires deployment of the corrective commit; SSH access using the available local key was rejected. No password or private server key is included here.
