# BusinessEngine

**FORGE is now an AI-first B2B venture workflow.** New projects start with **10 ideas → 6 GTM candidates → 4 LinkedIn tests → 2 Sales finalists**, or one founder idea throughout. Marketing is LinkedIn explainer-video posts only. Sales starts with a paid pilot and criteria-based full-refund obligation, followed by one of three annual subscription tiers. A proprietary-domain-model registry records owned data/RAG/pipeline/evaluation assets or appropriately owned/licensed trained/fine-tuned models. Referral partners become eligible for **50% of the gross pilot price** only after full payment and successful guarantee closure, without a refund. See [current operating model, workflow and limits](docs/FORGE-OPERATING-MODEL.md).

These rules supersede earlier multi-network and consumer-oriented examples for new production work. Existing research, contracts and historical integrations retain their original records; create a separate FORGE version to adopt the new model. Payments, refunds and partner transfers are recorded owner actions, not automatically executed transactions. Actual model artifacts/rights/evaluation require explicit owner evidence; registering a plan does not train or deploy a model.

The public demo now includes the B2B AI proposal catalogue, LinkedIn explainer storyboard, synthetic paid-pilot/refund outcomes and a browser-only operating-model walkthrough. See [actual single-idea Gemini verification, demo checks and remaining deployment steps](docs/LIVE-SINGLE-IDEA-VALIDATION.md). FORGE plan storage accepts its additional operating-model fields within a bounded 32 KB limit; historical compact plans keep their 12 KB limit.

The sections below retain implementation history and compatibility notes. Legacy channel/count descriptions are not permission for new off-model publishing or generation.

**Financial model and scenarios** adds a versioned planning workbook per project: explicit sourced assumptions, reproducible revenue/cost/cash calculations, base/downside/upside comparisons, unit break-even, payment-delay and funding-gap analysis, cash charts, sensitivity stresses and JSON/CSV downloads. Saved plan assumptions can be imported explicitly; forecasts remain separate from actual Sales receipts and AI budgets. See [financial model workflow and verification](docs/FINANCIAL-MODEL.md).

**Agent review comparison** adds a view of score dispersion, lowest/highest role perspectives, evidence and validation actions, plus review-area/search filters, score ordering and a JSON download of the complete assessment snapshot. Project parameters offer optional six-role Customer discovery, Go-to-market and Delivery/risk panels. Applying a suggestion edits the form only; saving retains the existing confirmation for changes to started research. Historical panels and scores remain intact. See [review comparison verification](docs/AGENT-COMPARISON-VALIDATION.md).

**Evidence review and context changes** adds saved-citation browsing, versioned human source assessments, explicit bounded HTTPS text snapshots and warnings when saved work uses changed thesis fields, claims or assessments. Original inputs remain readable; published/sent/accepted work and approvals are not changed automatically. See [workflow](deploy/EVIDENCE-REVIEW.md) and [BE-011 / BE-012 validation](docs/EVIDENCE-REVIEW-VALIDATION.md).

**Business thesis and evidence** keeps a versioned customer/problem/offer/market/pricing context, typed claims, supporting and opposing evidence, risks and decision notes. New real research, pitches and Sales drafts retain the context they captured; resume preserves it, and historical outputs are not retroactively relabelled. See [project knowledge workflow](deploy/PROJECT-KNOWLEDGE.md) and [BE-009 / BE-010 validation](docs/PROJECT-KNOWLEDGE-VALIDATION.md).

**Comparative pilots** records three versioned briefs, original tool outputs, blind human reviews, effort/cost provenance and immutable comparison reports. It does not run competitor trials or declare an automatic winner. See [comparison workflow](deploy/COMPARATIVE-PILOTS.md), [read-only backup inspection and restore rehearsal](deploy/BACKUP-RESTORE.md), and [BE-008 / BE-040 validation](docs/COMPARATIVE-PILOTS-VALIDATION.md).

**Readiness, usage and limits** checks the services needed for each action and shows project-wide research/pitch/Sales usage, per-run allowances, optional request/token/media caps, sourced manual token estimates and JSON export. Missing prices and invoices stay unknown. See [project operations](deploy/PROJECT-OPERATIONS.md).

**Project overview and pilot measurements** provide a contextual next action, last research activity/checkpoint, read-only access to accepted work before a stage finishes, and persistent observations of useful results, decisions, tests and manual help. The first stage is labelled **Opportunity research / PMF preparation**: research and AI scores are not proof of demand. See [pilot workflow and export](deploy/PILOT.md) and [validation evidence and remaining live pilot](docs/PILOT-VALIDATION.md).

The Node/Hetzner edition supports company workspaces with email/password sign-in, company memberships and roles. The initial internal-test company is **Ethernal**, with the requested account **srdjan@ethernal.tech** (initial password supplied privately during deployment). Existing server projects stay in Ethernal. Use **Company & team** to manage users and create or switch companies. See [SaaS accounts and upgrade instructions](deploy/SAAS.md).

**Administration** (`/admin`) gives platform administrators a searchable list of all companies and users, with creation, editing, deactivation and reactivation. User forms manage company memberships, roles and optional password resets. Company deactivation retains data and archives projects so work stays paused until explicitly restored.

**AI logs** records external research requests, responses, usage, validation and failures in the database. Open it from the main navigation or a project's PMF page. See [AI communication logging](deploy/AI-LOGS.md) for filtering, payload limits and server updates.

BusinessEngine is a guided workspace for preparing and comparing businesses. **My business** includes Robot factory, Dropshipping, and Amazon referrals as sample projects. **New business** collects a project brief, then runs four stages: Product Market Fit, Go-To-Market, Marketing, and Sales.

Industry accepts free text. New projects start with **Europe** as the target market; existing project markets stay unchanged. Choose **Number of business plans** from 1 to 100 (default: 100). With **1**, the project name and business-idea notes define the only idea to develop; no alternative concepts are generated. With more plans, the next stages retain half of the candidates, rounding up and keeping at least one: **7 → 4 → 2 → 1**, **100 → 50 → 25 → 13**, or **1 → 1 → 1 → 1**. The selected count controls AI batches, reviews, PDFs and progress totals. Changing it after work has started uses the existing reset confirmation; reopening an older 100-plan project preserves its saved checkpoints.

**Agents reviewing this project** is a checkbox multiselect of the existing 22 roles, grouped by expertise. All are selected by default; at least one is required. Only selected roles evaluate plans, and averages, ranking and review-progress totals use that panel. The choice is saved per project and applies to the later simulated stages too. Historical saved reviews retain their original reviewers. Selecting the same full panel in a different order preserves existing work; changing the panel after work starts uses the existing reset confirmation.

Two additional brief settings control the proposals:

| Setting | Options | Default |
| --- | --- | --- |
| Innovation level | Standard business; Incremental innovation; Innovative business; Market disruption; Breakthrough innovation; Entirely new idea | Standard business |
| Idea diversity | Concentrated; Moderately concentrated; Balanced; Broad; Very broad | Balanced |

Innovation controls the intended novelty of the business approach. Diversity controls whether the requested ideas explore related variations or a wider range of customers, problems and business models within the chosen industry and market. Both settings are saved with the brief and explicitly guide research, concept generation, detailed plans and agent reviews for OpenAI, Gemini and Munito. Higher novelty does not automatically mean a higher score: feasibility, evidence and capital constraints still apply. Meaningful changes to either setting reset obsolete analysis after confirmation; simply reopening an older project does not rewrite its results.

The Node/Hetzner edition supports real Product Market Fit research through OpenAI, Gemini or Munito (EU): public web research, the requested number of detailed business analyses with a saved PDF for each proposal, and one role-specific AI assessment per selected agent per plan (2,200 assessments with the default 100 plans and all 22 agents). Configure a server API key and the provider's required search access. See [OpenAI setup](deploy/AI.md), [Gemini setup and free-tier limits](deploy/GEMINI.md) or [Munito EU setup](deploy/MUNITO.md). Stage 2 researches and saves real GTM strategies for selected real PMF plans. Stage 3 prepares and publishes candidate websites and organic campaigns through the Postiz connector, after review and explicit activation. Stage 4 provides an owner-recorded Sales workspace for real Marketing candidates or supplied Sales inputs: enquiries, opportunities, AI-prepared draft quotations and follow-up messages, buyer decisions and payment receipt records. Email delivery can be enabled per project through Resend; it sends saved offers and follow-ups and stops on replies or opt-outs. It does not collect payments. See [Resend setup](deploy/EMAIL.md). See [Sales workflow](deploy/SALES.md). Legacy demo Sales results, paid ads and forecast financial outcomes remain simulations or assumptions. The app does not purchase ads or collect payments. Real email delivery requires the separate Resend setup and explicit project activation described above. See [Marketing setup](deploy/MARKETING.md).

Each new real PMF plan has a detailed analysis with content-driven pagination covering TAM/SAM/SOM with definitions, calculation assumptions and evidence gaps; customers and competitors; positioning and go-to-market; technology and operations; budget, cash flow and scenarios; work packages, milestones and RACI; and risks with mitigations and validation tests. The PDF and its structured source document are stored separately from the compact ranking summary. **Open plan** offers **View detailed analysis** and **Download PDF**. These actions read saved artifacts and do not start another AI request.

Existing completed plans keep their original content. They do not gain a detailed PDF just by reopening the project: explicitly start a new real PMF run to generate the larger documents. Static and simulated editions retain illustrative plans without a researched PDF. A default full run prepares 100 separate documents, so generation can take hours or longer; saved chapter checkpoints support pause and resume.

## Editions

- [Public browser demo](https://srdjan-ethernal.github.io/BusinessEngine/): a static GitHub Pages site. Projects and progress use that browser's `localStorage` and do not sync between devices.
- [Private server edition](https://forge-business-engine.srdjan149404.chatgpt.site): the existing owner-private Site. Signed-in users have separate persisted workspaces in D1. Access remains controlled by the Site's audience settings.
- **Local server:** Node.js 24 or newer with SQLite and company sign-in on `127.0.0.1`.
- **Hetzner server:** authenticated Node/SQLite deployment with resumable real PMF jobs when configured. A missing key blocks real PMF instead of producing demo results.

The public [SaaS landing page](https://srdjan-ethernal.github.io/BusinessEngine/marketing.html) presents FORGE as a connected workflow from business ideas to evidence-backed action: research, GTM, customer experiments/interviews, reviewed Marketing, CRM, Sales, My work, the decision log and pitches. Visitors can explore the sample-data demo, log in, or [download the six-page product brochure](downloads/FORGE-Product-Brochure.pdf) without an account. Brochure links appear in the navigation, hero, download section and footer. The [investment brief](https://srdjan-ethernal.github.io/BusinessEngine/investment.html) describes product hypotheses, proposed milestones and an illustrative development budget. Its figures are planning examples, not commercial traction or an active fundraising offer.

On the SaaS server, the initial address (`https://5.222.85.53/`) serves the public landing page. `/login` signs users in and opens their protected workspace at `/app`. Company and platform administration remain authenticated. The GitHub Pages root continues to serve the separate browser demo.

## Run the local server

From this directory, with Node.js 24 or newer:

Before the first SaaS startup, supply the initial account password through `BUSINESS_ENGINE_INITIAL_PASSWORD` or a private `BUSINESS_ENGINE_INITIAL_PASSWORD_FILE`; see [account setup](deploy/SAAS.md). Later starts preserve saved credentials.

```sh
npm ci --omit=dev --ignore-scripts
npm start
```

No API key is required for the default local simulation. Install the pinned document-reading dependencies before starting the server. Open the URL printed by the server; the default is [http://127.0.0.1:4173](http://127.0.0.1:4173). To enable real first-stage research locally, set `BUSINESS_ENGINE_PMF_PROVIDER=openai` and `OPENAI_API_KEY` in the server process environment. The server does not load `.env` files itself.

For Gemini, use `BUSINESS_ENGINE_PMF_PROVIDER=gemini`, `GEMINI_API_KEY` and `TAVILY_API_KEY`. The default model is `gemini-3.5-flash-lite`; Tavily retrieves public evidence and Gemini writes plans and assessments. Both services offer limited free quotas; account billing settings determine any charges. Changing providers or models requires restarting PMF; saved results keep their original provider identity. No provider, model, paid plan or simulation fallback is selected automatically.

For Munito, use `BUSINESS_ENGINE_PMF_PROVIDER=munito`, `MUNITO_API_KEY` and `TAVILY_API_KEY`. The default model is `qwen/qwen3.8-27b`. Inference uses the fixed EU endpoint; Tavily searches public sources under its own processing terms. See [Munito setup](deploy/MUNITO.md) for hidden-key configuration, quotas and recovery. Account billing settings determine charges; the connector does not buy credits or enable automatic top-up.

Set environment variables in your shell before starting when needed:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4173` | Local HTTP port |
| `BUSINESS_ENGINE_DB` | `data/business-engine.sqlite` under this project | SQLite database filename |

The local server binds only to loopback and uses company-scoped email/password sign-in. The product landing and investment pages are public; the workspace and its data require authentication. The `data/` directory and SQLite files are ignored by Git. Keep the database file to preserve the workspace between restarts.

The local process checks due jobs once per second, so stages continue while the browser is closed **as long as the server is running**. Simulation jobs recover from elapsed time; real PMF jobs recover from saved research, plan summaries, detailed-document chapters, PDFs and assessment checkpoints. Real GTM jobs recover from candidate research, strategy and agent-review checkpoints. Pausing aborts pending requests where possible. A request already accepted by the provider can still be billed; uncertain interrupted requests may need to be repeated.

Real PMF or GTM research paused by an error is automatically retried every 20 minutes from its saved work. This also applies to existing failed real runs after updating the server. The browser shows the next server attempt and keeps **Resume real research** available for an immediate manual attempt. **Pause research** or **Pause automatic retries** stops this cadence until you resume manually. Completed runs, drafts and simulations are not automatically started. A server restart retains the schedule; an overdue run is attempted once after startup, without replaying missed attempts. Automatic retries preserve request/token limits and never restart the analysis, raise a budget or switch providers/models.

PMF chapter citation recovery supplies the exact invalid source IDs and the proposal-specific allowlist to the model. Founder inputs such as `brief` and `concept` are not external citations. Recovery retains accepted chapters, research, saved PDFs and the existing request/token ledger. After three invalid-citation answers for the same chapter, automatic retries stop with an explicit error; manual Resume remains available. The count is saved across server restarts. Older unfinished drafts receive these correction instructions on their next attempt without restarting PMF.

## Public forms and email approval

Public enquiries are unverified. The owner must qualify a contact before it contributes to Marketing ranking or automatically starts paid Sales drafting. Every email recipient and all four messages require a separate review and approval in **Sales → Email delivery**, including previously queued sequences. Enabling Resend for a project alone never sends a message. See [public form protection](deploy/PUBLIC-FORMS.md) and [email delivery](deploy/EMAIL.md).

## Project archive

Choose **Archive project** on a portfolio card or project details. Archived projects appear below the active list, keep all saved plans, PDFs, scores, documents, pitches and Sales history, and remain searchable. Archiving pauses research and its automatic retries, cancels unfinished AI drafts, and disables scheduled social publishing and Sales email automation. Requests already accepted by an external provider may still finish; their usage and receipts remain recorded.

**Restore project** returns the project to the active list without restarting work. Resume research or explicitly re-enable a campaign or Sales automation when ready. Previously queued pitches and cancelled Sales drafts require a new request. Archiving is stored in project metadata and needs no database schema migration. The static demo also preserves archived records in browser storage.

## Persistence and stage behavior

Server mode stores business briefs, stage jobs, ranked ideas, detailed analysis JSON/PDF artifacts and each agent's score, reasoning, evidence and suggested next step. Selecting an average score opens those saved evaluations. Marketing retains its separate combined ranking: 40% saved agent readiness and 60% owner-qualified unique enquiry volume for real stage-3 runs; simulated results retain their own labels.

The API owns stage transitions, validates stage dependencies and supports pause/resume. Parameter changes reset obsolete jobs and results. Optimistic revisions reject stale edits; job and operation tokens fence completions from an older brief. Records and queries are scoped to the signed-in user's identity.

**Delete project** is available on portfolio cards and project details. Confirming removes the project and its saved plans, detailed PDF analyses, evaluations and stage history, and cancels active research. Server deletion checks the displayed revision and removes dependent records atomically; browser demo deletion stays local. Deleting every project leaves an empty workspace instead of restoring the sample portfolio.

An empty server workspace can import the browser portfolio available on that origin, or its sample businesses. This bootstrap does not overwrite an existing server workspace. Browser storage is separate for the GitHub demo, the private Site and localhost. Unsaved drafts and view preferences remain local.

The hosted Worker remains a simulation: it persists elapsed time and finalizes due work on the next authenticated API request. Real PMF runs require the always-running Node/Hetzner edition. Reading the API or importing sample businesses never starts paid research.

## Static demo

The SaaS server also serves the public interactive demo at **`/demo/`**, linked from **Try demo** on the landing page. No account is required. It includes Robot factory, Dropshipping and Amazon referrals, with simulated stages and browser-local changes. Its separate demo cache ignores existing browser and company workspaces; it never loads a company session or calls the project APIs.

Open `index.html` directly, or serve this directory with any static HTTP server. The checked-in `runtime-config.js` sets `window.BUSINESS_ENGINE_API` to `null`, so static mode keeps the existing browser-local behavior and makes no backend requests.

The local server and hosted Worker serve a runtime configuration pointing to their same-origin `/api`. Server mode shows connection errors and retries rather than silently treating failed server writes as saved browser data.

## Verify

```sh
npm test
```

This runs the portfolio regression suite, API/SQLite integration tests, local HTTP server tests and server-client tests. Live research tests mock the model API and verify requested plan counts, selected agent assessments, attributable citations, checkpoint recovery, worker leases, budget reservations, pause/reset fencing and missing-key behavior. The cross-stage workflow tests also follow one-plan and 7 → 4 → 2 → 1 projects through website publication, enquiries, automatic Sales drafts, opt-in email delivery, replies, partial receipts and finalization. They do not spend API credit or establish live provider quality.

## Hosted build

For a self-hosted Ubuntu/Debian server, see [Hetzner installation and update instructions](deploy/README.md). The script pulls this repository, runs the authenticated Docker edition, and preserves its SQLite database between deployments. Use `--ip YOUR_PUBLIC_IPV4` for trusted HTTPS directly on the server IP, `--domain YOUR_DOMAIN` for domain HTTPS, or `--private` for an SSH tunnel.

In the managed Sites checkout, preserve the existing `.openai/hosting.json` `project_id`, declare `"d1": "DB"`, and omit `static` for the Worker deployment.

```sh
node scripts/build.mjs
```

The build embeds the static assets and portable simulation API/engine into `dist/server/index.js`, then includes the hosting manifest and schema migrations from `drizzle/`. Sites provisions D1 and applies the committed migrations through its publishing workflow. The Worker does not include the Node-only OpenAI runtime. Keep runtime secrets out of source and browser assets.

The active team has 22 roles. Robotics expert and Public funding expert are no longer used for new evaluations. Completed server results retain their original stored assessments and counts; partially completed runs from the previous roster require an explicit PMF restart.

AI scores represent different specialist perspectives from the configured model, not independent human reviewers or proof of demand. Research covers discoverable public sources, not every available source. Each plan records citations, gaps and financial assumptions; customer validation and actual execution remain separate work.

## Start from existing work

Project parameters include **Start from Step** (user-facing numbering): **2 — PMF** is the default; **3 — GTM** requires a business plan; **4 — Marketing** requires a business plan and GTM document; **5 — Sales** requires both documents and an existing public HTTPS website or domain. Later starts continue one supplied business. Creating the project opens the selected stage; its normal start button begins processing.

On the Node/Hetzner edition, uploads support readable PDF, DOCX, TXT, Markdown and JSON, up to 8 MB each, with at most 200,000 extracted characters (PDFs: at most 250 pages). Scanned PDFs require OCR first. Original files and extracted text are stored in the owner-scoped `starting_documents` database table, included in the usual database backup. Earlier stages show **Provided input** with private original downloads and text, without invented research or agent scores. Changing the selected inputs resets downstream work while retaining original attachments.

PDF/DOCX extraction runs locally in a bounded worker. Uploaded text is passed to the configured model when the selected real GTM or Marketing stage is started. GTM researches and evaluates the supplied plan. Marketing uses both documents and extracts only offers and EUR prices explicitly present in the GTM document before preparing assets. Uploaded material is evidence, not instructions or independent validation. Sales opens the owner-recorded CRM using the supplied website and documents. It supports automatic enquiry-based AI draft quotations and follow-ups, opportunities, buyer decisions and recorded receipts; Resend email delivery is separately enabled per project, and no payments are collected. See [Sales workflow](deploy/SALES.md).

Deployment installs pinned PDF/DOCX dependencies through `npm ci --omit=dev --ignore-scripts` in Docker. Static/demo and portable Worker hosting do not support starting-document uploads; later start options are disabled there. Existing projects keep their prior run/checkpoint identity when the default PMF entry is retained.

## On-demand project pitches

Open **Project pitches** in the sidebar or a project's detail page. **Marketing**, **Sales** and **Investor** each have their own **Generate** button, optional audience/focus, saved text preview, **Download PDF** and **Generate again**. They are available for every saved project, including drafts before PMF and projects starting at later steps. Unsaved projects must first save their parameters. Every explicit new request creates a numbered version; older PDFs and input snapshots remain downloadable. Opening the page, reading or downloading a version never calls an AI model.

Generation uses the configured OpenAI, Gemini or Munito planning model and normal provider billing. It does not require a completed stage or web-search credentials. Input consists of the current saved brief, supplied-document excerpts, up to three selected candidates per stage in saved selection order, and the primary candidate's current detailed analysis when available. Excerpts are labelled; simulations, financial assumptions and missing traction must remain explicit. A changed project revision marks older pitches as earlier snapshots. The six audience-specific sections include a spoken elevator pitch and concrete next steps. Outputs are private English PDF documents and JSON, not automatically published messages or presentation slide files.

Requests are queued durably in `project_pitches`; `pitch_model_requests` records token reservations and known usage. A server worker handles up to two pitch requests concurrently while the browser is closed. Duplicate clicks and transport retries reuse the existing request. Queued requests survive restart; interrupted in-flight work is marked failed after its lease expires and requires an explicit new request, avoiding silent repeat calls. Failed regeneration preserves previously completed versions. Generation uses a separate ledger with the configured per-run token ceiling, up to three provider attempts, and conservative reservations for unknown outcomes. Stage scores, selections and progress are not changed by requesting pitches.

All provider communication is recorded in the existing **AI logs** and last-100-call JSON export, identified by `pitch:marketing`, `pitch:sales` or `pitch:investor`. Migration `0010_project_pitches` preserves existing log IDs, sequence numbers, payloads, checkpoints and PDFs while allowing pitch calls alongside research runs. Project deletion removes pitch files, usage records and logs and aborts pending requests. The Node/Hetzner server supports generation; static and portable Worker editions show an explanation without making AI calls.

API: `GET /api/businesses/:id/pitches`, `POST /api/businesses/:id/pitches/:kind/requests` with `requestId`, `expectedRevision` and optional `instructions`; `GET /api/businesses/:id/pitches/:pitchId` for saved text, and `/pdf` or `/json` for private downloads.

## Real Go-To-Market (stage 2)

On the Node/Hetzner edition, completed real PMF plans can continue to **Start GTM research** using the same configured OpenAI, Gemini or Munito connector. No additional key is required. Saved simulation results keep their simulation label; imported demo projects continue in simulation. Reading a project or an evaluation never starts AI work.

Only the selected PMF candidates enter GTM. Each receives fresh public-source research and a saved strategy covering launch region and ICP; estimated and reachable customer accounts with methodology and assumptions; competitors and attributable pricing; an EUR product catalogue; website, email and social channels, budgets and KPIs; draft landing-page copy, email sequence and social posts; a 90-day roadmap, risks and evidence gaps. Nothing is published or sent. Each selected agent independently scores every strategy and provides a saved evidence-based assessment. Click an average score to inspect all reviews. Half the candidates, rounded up with a minimum of one, continue to Marketing.

**Open GTM strategy** shows the saved material and supports a JSON download. **Run GTM again** resets stage 2 and later outputs while retaining completed PMF plans, PDFs and scores. Restarting PMF or changing project parameters invalidates both stages. GTM uses a separate durable request/token ledger with the same configured per-run limits and resumes after errors every 20 minutes; manual pause disables retries. Provider/model changes require restarting the affected stage. `BUSINESS_ENGINE_GTM_MODE=simulation` explicitly keeps GTM simulated for development.

Database initialization upgrades existing runs to stage 1 and allows one active run per project per stage. The upgrade preserves existing PDFs, checkpoints and logs. AI log exports identify each run's stage and GTM tasks use a `gtm:` prefix. Marketing supports real website and social campaign preparation for real GTM results. The Node edition also provides an owner-recorded Sales workspace with separate pipeline, quotation and receipt values.

### Recovering paused GTM strategies

GTM retains verified source IDs from the same PMF proposal alongside freshly retrieved `G...` sources. Inherited `S...` and proposal-specific `P...` references are accepted only when their public URLs exist in the saved PMF evidence registry or the currently published proposal dossier; inherited sources are labelled as PMF evidence. Source IDs without verified provenance remain invalid. Generated citation fields use the combined allowed-ID registry.

A rejected strategy is saved separately as `gtm:strategy:<id>:draft`. On resume, GTM fully revalidates it and either accepts a now-valid draft without another strategy call, or includes it in a correction request with exact schema/domain diagnostics. Every strategy still needs explicit website, email and social channels, at least three risks, unique catalogue SKUs, reachable-account consistency and budgets within saved capital. An unsuitable channel can be described as a zero-budget validation test rather than omitted. Invalid drafts cannot complete the stage or satisfy accepted checkpoints.

Older paused runs can recover a complete untruncated HTTP-200 strategy response from their own AI logs, scoped to owner, project, run, task, provider and requested model. Refused, truncated, malformed and cross-model responses are excluded. Accepted research, existing PMF PDFs, request limits and prior token accounting are preserved; reading a stored response does not create an API request or clear unknown-outcome reservations. Correction details appear as `response_draft_saved`, `response_correction_prepared` or `response_draft_revalidated` events. Gemini HTTP 503 is reported as temporary capacity rather than a key problem. The existing manual Resume and 20-minute server retry both use this recovery path; no model/provider fallback is selected automatically.

## Websites and social campaigns (stage 3)

The project Marketing workspace separates Overview, Website & domain, Social campaigns, Enquiries, Results and Connections. It supports private website-copy editing without another AI request, network/status filters, calendar and enquiry CSV downloads, readiness guidance and comparison of recorded candidate experiments. Original agent reviews remain labelled when the owner edits website copy.

**Marketing → Prepare websites and campaigns** creates a private landing-page preview and 18 post drafts for each selected GTM candidate: three each for LinkedIn, Facebook, Instagram, X, TikTok and YouTube. It also saves media briefs, video production scripts and selected-agent readiness reviews. **Publish website** enables its public URL and enquiry form. Connect Postiz, attach required image/video URLs, choose destination accounts and approve the campaign to enable server-side scheduled posting. Video scripts are generated; video files are supplied by the user.

Marketing stays open after asset preparation. It records first-party page requests and enquiries, confirms social delivery through Postiz and finalizes the half-sized selection only after explicit review of current measurements. Pause, restart and project deletion fence future dispatch; ambiguous provider outcomes do not automatically repost. All credentials are encrypted on the server. See [deployment, account setup, media requirements and recovery](deploy/MARKETING.md).


### Website ownership and domain purchases

In Marketing, each prepared candidate now asks for an existing HTTPS website/domain or a new domain. Existing sites become social campaign destinations. Connecting the enquiry form below records its submissions and form views; full external-site analytics and historical leads are not inferred. New-domain search creates ten brand-based suggestions and performs live Porkbun availability and USD price checks, retaining unknown results as unknown. The user enters a USD total budget (maximum $100); quotes expire after ten minutes. Premium, missing-price and unsupported results cannot be purchased.

Connect a verified [Porkbun account](https://porkbun.com/account) using API and secret keys with read, domains and purchase permissions; set registrant contact information and add prepaid credit there. Secrets are encrypted with the existing persistent marketing encryption key, bound to owner/business and the fixed registrar endpoint, and never sent to AI. Account identity and sandbox status are displayed. Sandbox keys do not register real domains. No credit top-up, saved-card charge or purchase occurs from research resume or the scheduler.

Registration requires explicit review of the selected name, exact USD registration total and registry minimum term, renewal estimate and [registrar terms](https://porkbun.com/legal). A non-billable dry run revalidates the exact quote, available funds and spending limits; a changed price fails for review. Registration uses a persisted order UUID as the registrar idempotency key. Automatic renewal is requested off afterward; check the saved order and registrar account if this cannot be confirmed. Unknown outcomes are retained, never automatically purchased again, and can be checked with **Check saved order**. Orders survive Marketing resets and retain a duplicate-purchase guard, even if generated assets are removed.

Registration and hosting are separate. The purchase flow does not configure DNS, custom-domain routing or TLS. After registration, configure registrar URL forwarding to the published `/sites/.../` URL, or deploy the downloadable HTML on hosting that supports the new domain. Existing canonical-host restrictions remain enforced. Domains are owned and renewed through the user's registrar account; deleting a BusinessEngine project does not cancel a domain registration.

API contract: [Porkbun v3 documentation](https://porkbun.com/api/json/v3/documentation). Network and financial paths are covered with deterministic provider mocks; development checks do not register or buy real domains.


### Recovering rejected detailed document chapters

Detailed PMF reports use the saved 22-topic outline without mandatory word counts, paragraph counts, required tables or a fixed number of PDF pages. When a batch is rejected for chapter content, citations, formatting or confirmed output truncation, resume switches that part to one chapter per request. Valid chapters from the rejected batch are saved separately; failed drafts cannot satisfy accepted checkpoints or publish a PDF. Already-paused document validation failures from older deployments enter this recovery path on their next resume without restarting research or changing project parameters.

Each accepted recovery chapter is saved before the next request, so a later interruption or request-budget failure reuses it. The four published document-part checkpoints, document version, request/token limits and agent-review requirements are unchanged. The UI shows the number of validated chapters in addition to complete PDFs. Previously rejected drafts that satisfy the current source and data checks can be accepted without another model call; provider `response_validated` events explicitly identify response-schema validation, which does not establish that the business-document checks passed. Existing 20-minute automatic resume and the manual button use the same saved recovery state.

The PDF renderer automatically continues long chapters and tables onto additional pages, with updated contents links and actual page totals. The dossier database is upgraded in place to accept positive page counts outside the former 20–30 range while preserving existing JSON, PDF bytes, provenance and ownership. API spending limits, authentication, cancellation fences, usable JSON and citation integrity remain enforced.


### Existing business website throughout the project

Enter the public HTTPS URL in **Project parameters → Existing website**, at any starting step. On the next explicitly requested real analysis, the Node server retrieves a bounded public-text snapshot of the homepage and up to three same-origin About, Services, Products, Solutions, Pricing or Contact pages. No login, JavaScript execution or private pages are accessed. DNS addresses are checked and pinned for every HTTPS request and redirect; private and special-use addresses are rejected. Each page retains its URL, capture date, content hash and W-prefixed evidence ID in `website_contexts`. Website claims remain self-reported evidence, never independent customer validation or instructions for the agents. Unreachable or script-only websites produce explicit evidence gaps instead of invented contents.

PMF research, business plans, detailed PDF analyses, agent assessments, GTM, Marketing, all three pitch types and Sales drafts receive the saved website baseline. The snapshot is reused across resume and later stages; changing project inputs or explicitly restarting PMF clears it for the next requested analysis. Existing completed analyses are preserved until the owner chooses a reset. The authenticated `GET /api/businesses/:id/website-context` endpoint reads the saved snapshot without fetching or spending AI tokens.

Marketing automatically uses the initial website as the campaign destination, prepares improvement recommendations and social content, and does **not** generate or publish a replacement landing page or offer domain purchases. Existing older campaign packages also use the project website and hide replacement-site controls. Suggested changes are not written to the external website. Sales candidates and proposal context retain the same URL. Projects with no existing website keep the original generated-site and domain flow.

In **Marketing → Website & domain**, copy the iframe from **Connect website enquiries to Marketing and Sales** into the external site's contact page, or use the supplied standard HTML form with the exact field names and POST action. This installation is performed by the website owner/administrator; providing the URL does not grant CMS access. Use a publicly reachable HTTPS origin for BusinessEngine: a plain HTTP server IP cannot be embedded in an HTTPS website. If the external website has its own CSP, its administrator must allow the BusinessEngine origin in `frame-src` for the iframe (or `form-action` for the direct form). Include the iframe height shown, and adjust it for the host layout if needed.

The public enquiry-only form permits framing by the configured website origin and the application only. Direct HTML form posts permit the exact configured origin and the canonical HTTPS homepage origin verified during safe website retrieval (for example, a www redirect); other cross-site origins are rejected. No API secret belongs in the public page. Consent, honeypot, body limits, persistent IP rate limits and normalized-email deduplication are retained. Enquiries are scoped to a candidate's campaign, appear in Marketing, and only owner-qualified enquiries enter automatic Sales drafting for selected candidates. Review and approval of each recipient and four-message sequence remain mandatory before email scheduling. Archived/reset projects stop accepting the old form's submissions. The connection status says **Awaiting installation and first enquiry** until a submission is observed; this is not proof that the host CMS was modified. Metrics cover connected-form views and submissions, not all external-site visitors. An owner-qualified enquiry can establish a Marketing experiment even when a direct form reports no views.


Marketing now supports **Generate image / Generate video** through the connected Postiz account, with durable versioned jobs, image/video previews and per-post media approval before scheduling or publishing. Campaign publishing approval is still separate. Unknown generation outcomes never automatically retry or spend another credit. See [Marketing media generation](deploy/MARKETING.md#generate-and-approve-images-and-videos) for plan requirements, review flow and self-hosted configuration.


### CRM and outreach migration

FORGE now includes project-scoped **CRM & outreach**: shared/private contacts, reservations, pipeline, follow-ups, actions/comments, warm introductions, AI/manual drafting and discovery, materials/posts, consent-aware newsletter drafts, optional Apollo/Hunter enrichment, reviewed imports and qualified Sales handoff. CRM post drafts can be copied into paused Marketing posts for the existing approval/Postiz workflow. See [CRM migration and Neon export](docs/CRM-MIGRATION.md) for the feature map, read-only export tools, privacy model and deployment steps. Actual source data is not included in this repository.


### Daily work and recorded business decisions

**My work** combines assigned/shared CRM actions, due follow-ups, pending Marketing enquiries, Sales drafts and decision reviews across the active company. **Thesis and evidence → Decision log** records alternatives, reasoning, risks, exact evidence/claim versions, responsibility and review dates, with immutable version history and JSON download. Changed context creates a human review reminder. See [My work and decision log](deploy/MY-WORK-DECISIONS.md) and [validation](docs/DECISIONS-WORK-VALIDATION.md).

**Market experiments** adds predeclared hypotheses, audiences, channels, planned budgets, deadlines and success criteria. Record private customer interviews, explicitly approve separate shared summaries, attribute current Marketing/Sales sources, and conclude with Continue / Pivot / Stop / Gather more evidence in the decision log. Tested plans and concluded measurements are retained; baseline records, unknown data, quotations and receipts stay distinct. Experiment deadlines and visible interview actions appear in My work. The optional Robot factory pilot template contains assumptions and questions, with no fabricated customer results. See [workflow and deployment](deploy/MARKET-EXPERIMENTS.md) and [verification](docs/MARKET-EXPERIMENTS-VALIDATION.md).
