# Business thesis, claims and evidence

In the Node/Hetzner workspace, open **Thesis and evidence** from the navigation or **Business thesis and evidence** on a project overview. This is a project/company-scoped workspace. The public demo and editions without this server capability show an availability notice and make no knowledge requests.

## Business thesis

Save the customer problem, target customer/buyer, offer/value, market, pricing assumptions and open questions as one version. The initial form suggests available project-brief values; saving is explicit. Each version retains its author, time and reason. Read earlier versions from the same page. Saving a thesis never overwrites the project's original parameters, operational budget, website, catalogue prices, documents, scores or approvals.

New real research runs capture the current thesis and a bounded snapshot of its typed claims when the durable run is created. PMF plans, GTM and Marketing prompts receive that captured context. Their system instructions retain uncertainty, opposing evidence and conflicts with older upstream material. Campaigns inherit the context of their Marketing preparation run. A pitch captures its context when requested; a Sales AI draft captures its context when queued. Later changes to the thesis do not change those saved inputs. Existing checks on Sales enquiries, catalogue and commercial inputs remain in effect.

**Resume retains the original run snapshot.** It does not replace the context with the newest thesis or repeat accepted work because the thesis changed. A pre-upgrade run with no recorded context remains unlinked. To use a different context in an existing research stage, use the existing explicit restart workflow and its reset explanation. Reading the knowledge page does not restart anything.

**Output context** shows which thesis was captured by research runs, saved stage results, plan PDFs, campaigns, pitches and AI-prepared quotations. Older outputs, provided documents and manual quotations without this provenance are not assigned today's thesis. Their original material remains readable through the existing workspaces. This package does not rewrite historical PDFs or add a new automatic stale-output/regeneration workflow.

## Claims and evidence

Record a claim against an explicit thesis version. Its origin is one of:

- **Sourced statement:** requires a linked public source. This label is not independent verification of the statement.
- **Derived calculation:** requires a linked calculation record containing inputs/method. This is a recorded derivation, not a spreadsheet engine that verifies the arithmetic.
- **Founder input:** a founder-supplied statement or assumption, possibly without external support.
- **Model estimate:** explicitly unverified model output; it is not converted into a fact.
- **Experiment result:** requires an owner-recorded experiment observation. It is not a verified interview, delivery event or payment solely because someone recorded it.

Evidence records have a title, origin, source/observation date, excerpt or inputs, limitations, author and saved time. A public source needs an HTTP(S) reference without credentials. References are not fetched automatically. Submitted text is treated as plain text and as untrusted input in model prompts. Do not include credentials or material you cannot share with the configured providers.

Link multiple records as **supports**, **opposes** or **context**, with a reason for each relationship. Record related risks, decision notes and references to existing saved outputs from this same project. Decision notes here are explanatory text; the separate structured decision-history task is still pending. These links do not approve an external action or establish that an output cites the claim automatically.

Saving a correction creates a claim version; **Read / history** retains the original and its evidence relationships. Evidence records are immutable: add a corrected evidence record and link it in a new claim version. Old claim versions continue to refer to their original records.

Claims are not silently carried to a new thesis version. Use **New version** on a claim, select the new thesis and review its evidence. New AI work includes at most the 20 most recently saved current claim versions linked to the captured thesis, with up to six evidence excerpts each. Excerpts, rationale and risk text are bounded; coverage states omitted and other-thesis counts. The complete saved records stay in the workspace/export. These context snapshots add input tokens to later generation under existing usage limits; saving or reading alone makes no provider call.

## Retention, limits and export

**Export knowledge** downloads versioned JSON containing theses, all claim versions, evidence, relationships and currently discoverable output context. It can contain private business material and internal author identifiers; it is an owner/team export, not a public client report. It omits provider credentials, raw AI logs and Sales contact/message payloads. Deleted/replaced outputs may remain as historical reference IDs in claims; this export is not a backup of those documents.

Archived projects are read only. Company authentication, current-company protection, project ownership and same-origin write checks apply to reads, history, writes and export. A repeated request with unchanged content reuses its result. A stale knowledge revision cannot overwrite another editor's work. Knowledge saves use their own revision and do not change active job fences or project approvals. Deleting a project cascades through its knowledge; archive it to retain the records.

Bounds: 100 thesis versions, 100 claims, 50 versions per claim, 200 evidence records, and 12 evidence/output links of each type per claim version. Claim/thesis text fields are bounded. All records are scoped to a single project; copying an ID from another company or project does not grant access.

The additive `0023_project_knowledge` schema does not seed theses or rewrite existing outputs. Normal Node startup creates the new tables. Follow the [usual deployment procedure](README.md) and preserve a [consistent backup and connector key](BACKUP-RESTORE.md). The offline inspector includes counts for the new knowledge tables.

Manual source assessment, bounded public-text snapshots and recorded-context impact warnings are now available; see [evidence review and context changes](EVIDENCE-REVIEW.md). Automatic truth verification, semantic dependency analysis, automatic claim extraction, selective regeneration and a structured decision log remain separate work. See [initial knowledge validation](../docs/PROJECT-KNOWLEDGE-VALIDATION.md) and [review/impact validation](../docs/EVIDENCE-REVIEW-VALIDATION.md).
