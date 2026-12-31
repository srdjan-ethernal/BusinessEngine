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

No real proprietary model has been built or owner-attested for this test. Actual publication and paid-pilot sales retain their evidence and approval gates. Payment/refund/referral transfers are not made by this application. At the end of the initial verification the corrective commit still required deployment; SSH access using the available local key was rejected. No password or private server key is included here.

## Recheck after deployment of 2954198

The user deployed that commit and requested continuation. The updated public demo was exercised on Hetzner: paid-pilot results, annual tiers, the interactive payment/refund example and reload persistence worked without recorded browser errors.

The original one-idea project completed **all 22 actual Gemini Marketing assessments**. Its campaign contains a private generated website, one paid-pilot catalogue entry, three annual catalogue entries and three LinkedIn drafts with explainer scripts. No video media is attached or approved; Postiz is not connected for this project. Website publication, social automation, traffic and enquiries remain zero. The authenticated private website preview and all saved reviews were readable.

Actual Marketing finalization correctly rejected the project with **422**, because no traffic or confirmed publication had been recorded. No synthetic traffic, fabricated customer enquiries, model ownership attestations or paid-pilot receipts were inserted to pass that gate. Marketing preparation is complete; a real measured campaign is a separate remaining step.

### Sales verification using the same idea

A separate project, **FORGE Sales verification — AI procurement assistant**, ID `business-sales-verify-myc2kh74`, uses the existing **Start from Sales** workflow. Its business-plan and GTM uploads are the original idea's actual saved AI outputs. The supplied existing website is the user's public FORGE GitHub Pages demonstration, explicitly identified as a technical entry point rather than a live procurement business. The earlier stages are labelled **Provided**, with no invented scores or Marketing measurements. The original project and its campaign were retained.

A clearly labelled synthetic internal enquiry was created in this copy. Three provider-confirmed **HTTP 503 / UNAVAILABLE** responses were preserved in the AI log. The fourth draft version completed through **Gemini `gemini-3.5-flash-lite`**, using 876 input and 663 output tokens. It produced four discovery questions and four saved drafts: an initial response and follow-ups for days 3, 7 and 14. Missing approved commercial/model facts resulted in **zero priced quote items**, as required. No deployed model or accepted paid pilot was fabricated.

The synthetic enquiry was then closed **without a sale**, with a reason explicitly stating that this was a technical test rather than a real customer outcome. Sales finalization succeeded and its snapshot survived fresh reads and a browser reload. The AI history shows the successful version; all four message drafts and their download links were visible. Recorded receipts, accepted quote value, outbound email messages and actual money movements remain **zero**. Automatic email delivery was off throughout.

### Problems found and corrected

The live Marketing dashboard still described six-network packages and counted LinkedIn posts without an attached, approved explainer video as media-ready. FORGE copy now describes LinkedIn explainer packages and **Assets ready for review**. Its readiness count requires the script, an attached HTTPS video, media approval and exact video approval. Historical multi-network readiness retains its own behavior.

The website editor could save successfully on the server but show a failed-save message when its subsequent refresh accessed account fields removed by the LinkedIn-only form. Capture and schedule restoration now skip absent account controls. Regression coverage exercises both saved schedules and historical accounts in a LinkedIn-only form, as well as video/script/approval invalidation.

Human review also found unsupported performance claims in the generated private copy, including a purported verified accuracy result. The website and all three LinkedIn captions/scripts were edited through the authenticated API to describe proposed capabilities, actual evidence requirements, measurable pilot targets and non-automatic annual conversion. The changes were read back in the private preview. These are owner-reviewed edits; the original 22 AI reviews still apply to the earlier AI version, not a new independent evaluation of the edits. Nothing was published or sent.

Final regression for these interface corrections: **725 tests passed, 0 failed, 0 skipped**, approximately 141 seconds. The new source changes still need deployment to Hetzner; no new database migration or dependency is involved. Live publishing, actual video generation/approval, real customer pilot acceptance, transfers and refunds were not performed or represented as tested commercial outcomes.
