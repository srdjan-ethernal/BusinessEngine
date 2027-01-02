# FORGE: AI-first B2B operating model

This operating model supersedes the earlier multi-channel/consumer-oriented workflow for new FORGE work. Existing records retain their original meaning, inputs, artifacts, approvals and commercial history. Do not use old campaign approvals or old promotional videos to represent the new product without reviewing them against these rules.

## Seven rules

1. **B2B only.** Identify a business buyer, budget owner, business problem and measurable value. Public enquiries and paid-pilot records require a company.
2. **LinkedIn marketing only, with explainer video.** Every published post requires a real attached video, a usable production script, preview and explicit approval of that exact caption/script/media combination. A website is a conversion destination, not another distribution network.
3. **Paid-pilot Sales entry, backed by criteria-based money back.** Agree scope, metric, baseline, target, measurement, delivery duration and the assessment/claim deadline before payment. Failure to meet agreed criteria creates a full gross-pilot refund obligation. A received claim is a disputed/open obligation until reviewed; it is not itself proof that a criterion failed.
4. **Exactly three annual subscription tiers.** Starter, Growth and Enterprise have distinct names, increasing annual prices, explicit scope and limits. There is no monthly subscription offer. Actual prices are set and reviewed for each business, not invented as a universal FORGE tariff.
5. **Referral network: 50% of the gross pilot price.** Full pilot payment, a successful outcome and closure of the guarantee without a refund/open claim are prerequisites. Amounts round to the nearest cent, with half cents rounded up. There is no annual-subscription referral share in this rule.
6. **AI-first.** AI performs the core customer workflow, rather than only producing promotional material for an unrelated business.
7. **Every venture needs proprietary AI assets and evaluation.** An owned domain model using RAG, owner-controlled/licensed data, a versioned domain pipeline and proprietary evaluations is acceptable. An owned trained model or an appropriately licensed fine-tuned model is also acceptable. Distinguish ownership of data/pipeline/evaluation assets from a licence to foundation-model weights. A bare API wrapper or unsupported ownership claim is insufficient.

The central policy lives in `server/forge-policy.mjs`. It supplies strict proposal schemas and common instructions to the real research, GTM, Marketing and pitch paths. New production Node projects adopt policy version 1; it cannot be removed through parameter updates.

## The smaller default funnel

**10 ideas → 6 GTM candidates → 4 LinkedIn market tests → 2 Sales finalists.**

New FORGE projects default to ten plans and support one through ten. One founder idea stays one throughout. Other supported small batches retain `ceil(initial × 60%)`, `ceil(initial × 40%)`, `ceil(initial × 20%)`, with at least one and never more than the available upstream candidates. Later starts with supplied documents retain their existing single-business input rule.

The counts apply to real PMF selection, GTM selection, Marketing finalization, server simulation, browser simulation, progress and the setup funnel. Old non-FORGE projects retain their original count/checkpoints and half-selection semantics; opening them does not rescale an already paid run. Research reads and downloads do not start new calls. A standard 22-role panel assesses ten initial plans with 220 role assessments; smaller selected panels remain available.

## User workflow

### Opportunity and business model

Create a new project, describe the industry and target business customer, choose the small plan count and reviewer panel, and run research. Each new researched proposal includes its B2B buyer, AI workflow, proprietary-model development plan, paid-pilot criteria, three annual tiers and referral conditions. Proposed model capabilities remain planned.

Open **Operating model & paid pilots** from the project header, overview or wizard. Import a saved proposal as an editable draft, or enter the model manually. Saving creates a new blueprint version. Importing a different candidate resets the actual model evidence; an ownership/evaluation attestation is not inherited from another candidate. A blueprint can be linked to a candidate or explicitly be project-level.

For later starts with legacy uploaded documents, register a FORGE blueprint before the missing model structure can be used in new analysis. Captured blueprint versions feed new GTM/Marketing generation, including the reviewed paid pilot and annual prices. Updating a blueprint does not silently replace old outputs or inherit approvals. Publishing checks the current reviewed catalogue and model evidence.

### Proprietary-model registry

Record planned/development/evaluated/deployed status, a versioned artifact or domain-pipeline reference, owner, ownership/licence evidence, domain/training-data rights and evaluation evidence. Evaluated/deployed status requires the owner's explicit attestation and all evidence fields. FORGE neither fetches these artifact references nor independently certifies them. It does not train, fine-tune, host or independently benchmark a model merely because a registry entry exists.

Before a paid pilot can be created, the selected model must have the required owner-recorded evidence. The public claim remains an owner attestation, not a platform-issued certificate. Changing the selected candidate requires matching model evidence.

### LinkedIn explainer workflow

New Marketing generation prepares three LinkedIn posts per selected candidate, each with a production script. Postiz remains the publishing/generation connector. Generated-media review still applies; the final LinkedIn explainer review also binds the exact post content and attachment, including externally prepared videos. Replacing a clip or editing copy/script invalidates that approval.

The publishing API rejects other account selections. Dispatch rechecks current video/campaign readiness before provider submission. Legacy scheduled posts from other networks return to drafts. Unsupported queued legacy media requests are cancelled before spending another generation credit; already accepted/in-flight provider operations retain their honest historical outcome. Historical posts remain readable and are not automatically republished. Already accepted remote scheduled work must be managed in the provider; local pause cannot recall it.

New CRM marketing drafts and experiment distribution follow the LinkedIn rule. Customer interviews, website conversion measurements, referral relationships and direct pilot conversations remain valid evidence/work, rather than extra marketing distribution channels. Sales email is a reviewed response/follow-up to the B2B commercial workflow, not permission for cold email marketing. Legacy Sales AI and email cannot restart new off-model work in the production Node service.

### Paid pilots, guarantees and annual offers

1. Record the buyer company/contact, saved candidate, optional referral partner, agreed start, and reference to pre-agreed scope/criteria.
2. Create the paid-pilot offer draft after the current Sales workspace is available. The draft enters the existing quotation/download/email-review workflow with its frozen terms. An existing matching open enquiry can be reused.
3. Record full payment only after receipt. This creates an owner-recorded Sales receipt against the accepted pilot quote; it does not charge or verify a bank transaction.
4. Record delivery start using the agreed contract date. The guarantee deadline cannot be silently moved by entering a different start date; newly agreed terms require a new contract workflow.
5. After delivery, assess every agreed criterion and record measurement/evidence. Failed criteria open `refund_due`; successful criteria open `passed`. A received guarantee request opens `claim_open`. Review a claim against the same criteria; keep the claim/resolution history. A completed voluntary/full refund may also be recorded against an open claim.
6. Record a completed full refund with its reference when applicable. The original gross receipt remains in Sales history; the pilot ledger separately shows refund and net pilot receipts. A refunded pilot never earns a referral commission.
7. A successful pilot becomes `closed` only after its assessment/claim deadline, with full payment and no unresolved claim/refund. Its linked referral can then become eligible for 50% of the gross pilot price. Recording a payout requires the reference to an actual transfer made elsewhere; duplicate payout records are refused.
8. Create one annual subscription offer using one of the three frozen tiers after successful guarantee closure. It has a separate Sales opportunity, so the accepted pilot quote does not prevent acceptance/payment of the annual offer. Annual buyer responses and receipt/correction records use the existing Sales UI. Pilot quotes, buyer identity and pilot receipts cannot be rewritten through the legacy quote path.

An unpaid draft/offer can be closed without a sale, with a reason. Its quote and outcome remain in history. Paid pilots use delivery/guarantee/refund states instead of unpaid cancellation. The overview prioritizes due assessments, open claims, refund obligations and guarantee closure; accepted offers alone do not establish a successful pilot.

Each pilot has an **Open pilot dossier** action for its frozen agreement, saved history and recorded results. Download a PDF progress/outcome snapshot or a private internal JSON export. Later model edits do not rewrite that agreement; no missing measurement or historical event is invented. See [pilot dossier and download behavior](PILOT-DOSSIER.md).

Pilot criterion assessments can be [saved as partial drafts and resumed later](PILOT-ASSESSMENT-DRAFTS.md). Drafts remain separate from completed measurements and financial obligations. Finalization requires complete evidence after the agreed delivery duration; changed claim context and concurrent saved work receive explicit review before use.

[Annual conversion tracking](ANNUAL-CONVERSION.md) follows the linked Sales quote through buyer decisions, partial/full receipts and corrections. Each pilot links to its original annual quote, My work shows outstanding accepted balances, and dossier downloads bind the displayed Sales revision. Annual amounts remain separate from pilot receipts and do not establish subscription activation or ARR.

[Annual customer onboarding](ANNUAL-ONBOARDING.md) adds five delivery checks with evidence, blockers and optional dates. Preparation can start before payment; recording customer handover separately requires a fully recorded accepted annual offer, completed checks and explicit review. My work follows preparation and later financial corrections. A reasoned reopening retains prior handover history without activating an account or subscription.

[Customer success reviews](CUSTOMER-SUCCESS.md) follow recorded handover with actual customer outcomes, health observations, evidence and next actions. Review dates create My work follow-ups; reminders can be paused with a reason and resumed through a new plan. Earlier observations remain in pilot history. Reviews do not renew contracts, resolve financial obligations or send messages.

[Annual agreement dates and renewal planning](ANNUAL-RENEWAL.md) record explicit annual start/end dates and renewal-review timing after handover. Reviewed customer discussions drive My work reminders; non-renewal intent can close a reminder and a later follow-up can resume it. Reasoned date corrections retain older versions and require a fresh review. No contract renewal, cancellation or service activation is executed.

[Renewal offers and payments](RENEWAL-OFFERS.md) prepare a distinct Sales quote for a reviewed next annual period, using one frozen tier. Actual buyer decisions and receipts stay separate from the original annual ledger. My work links to each exact renewal quote/balance. Unaccepted unpaid drafts can be withdrawn with a reason, including in historical Sales workspaces; accepted offers cannot be silently replaced. Source changes invalidate pending renewal email eligibility without advancing or activating service.

There is **no payment, refund or partner-transfer processor** in this delivery. There is no card charge, automatic bank reconciliation, automatic subscription activation/renewal or real model training. Existing approved Resend delivery remains the external email mechanism. Tax calculation is not performed; gross prices are entered contract amounts. All final offers and terms retain their review steps.

## Financial interpretation

Annual offer prices are the actual commercial catalogue. For new proposal financials, the Starter annual price is converted to an internal monthly revenue equivalent per assumed active account, with monthly serving and fixed costs. This is not a monthly offer or a forecast of recurring monthly cash receipts. Cash ROI/payback remain unknown where annual collection dates, renewal/churn, pilot refunds and partner cash timing have not been modeled. The separate financial workbook remains a manual scenario tool; it is not an automatic subscription ledger or full accounting system.

## Historical projects, demo and publication schedules

For a legacy project, **Create a separate FORGE version** retains the original and copies its brief into a new project. Uploaded document IDs, accepted outputs, approvals, receipts and agreements stay with the original; they are not silently reclassified. The new project starts at research and does not automatically dispatch it. Old automatic research resume is held until a conforming project exists.

Fresh public demos are Robot Factory AI, AI Procurement OS and AI Compliance Desk, with synthetic results. Their wizard uses AI-first B2B proposals, LinkedIn explainer storyboards and paid-pilot outcomes. The public operating-model walkthrough includes a saved browser-only success/refund scenario, three annual tiers and referral eligibility. It makes no company API request. Stable internal IDs and a frozen English translation map preserve older browser records without renaming a saved consumer business into a supposedly evaluated AI business. See [single-idea live verification and demo corrections](LIVE-SINGLE-IDEA-VALIDATION.md).

The landing page, investment introduction and downloadable six-page brochure now describe this model. Public social links point to LinkedIn. The existing local FORGE YouTube and Facebook publishing automations were paused. The LinkedIn schedule was retained and its instructions updated to require a reviewed explainer video and the new rules; it must skip when no matching material exists. Already published posts/accounts were not deleted. No post was published by this development work.

## Storage, API and deployment

`0029_forge_operating_model.sql` adds `forge_projects`, immutable `forge_blueprints`, `forge_partners`, `forge_pilots`, `forge_events` and content-bound `forge_video_reviews`. The canonical Node schema and Drizzle migration agree. The Node initializer installs these additive tables on restart. Backups include them. Project deletion cascades within its company/project scope.

`GET /api/businesses/:id/forge` returns scoped state, proposed candidates, model readiness and pilot/referral states. `POST .../forge/blueprint`, `/partners`, `/pilots` and `/pilots/:pilotId/{offer,cancel,payment,start,assess,claim,refund,close,commission,annual}` use a stable request ID and expected FORGE revision. `GET .../forge/export` retains the model, pilots and event history; exact blueprint versions are readable by their saved ID.

The existing session/company identity supplies the author. Writes use atomic revision checks and archive fencing; commercial quote creation also checks the current Sales workspace revision. Duplicate or conflicting requests do not duplicate receipts, commissions or annual offers. Reading and exporting starts no AI call. No new credential, dependency or payment subscription is required. Docker includes the new frontend assets.

## Verification

Coverage includes the seven-rule schemas; actual PMF orchestration for ten B2B AI plans and 220 reviews; the 6/4/2 GTM/Marketing/Sales continuation; one-plan and legacy compatibility; proprietary-model evidence gating; frozen criteria/prices; payment/claim/refund/commission/annual states; concurrent saves/replays; company scope; archives; overdue next actions; exact video approval/invalidation; LinkedIn-only mocked provider dispatch; B2B enquiry privacy; and public demo isolation.

Full regression and final focused results are recorded in [development validation](FORGE-VALIDATION.md). All commercial/provider fixtures are synthetic. Automated checks do not establish independent model ownership, a real customer result, legal approval, payment processing or a live Hetzner deployment. The brochure has six pages; rendered cover, pilot and referral pages were visually inspected. Manual browser acceptance of the entire new UI and a server rollout are not claimed here.
