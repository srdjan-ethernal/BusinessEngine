# Evidence review and context changes

Open **Thesis and evidence** in a saved Node/Hetzner project. This extends the [versioned knowledge workspace](PROJECT-KNOWLEDGE.md); existing work is not regenerated or relabelled during upgrade.

## Inspect and record a source

**Saved research sources** reads references already retained in business-analysis documents, stage research/GTM and accepted research checkpoints. It does not search the web or invoke AI. The catalogue includes source IDs, originating document/job, provider identity, retrieval time and any retained model finding. A model finding is explicitly not a verbatim quotation or proof of demand. Simulated/unknown provider origins retain those labels. At most 500 references are shown in deterministic document/stage/checkpoint order; additional references remain in their original saved work.

Choose **Record in evidence library** to create an explicit record. Review the excerpt, date and limitations. Publication year is separate from retrieval/observation date. Source type, territory and metric unit/period may be recorded; unavailable values stay unknown. The original reference identity is retained. Manually edited text remains a user record, not a newly verified source.

## Assess relevance to a claim

Link an evidence record to a claim first, then open the evidence card and choose **Assess against claim**. Select the exact claim version and record one of:

- **Supports this claim**
- **Opposes this claim**
- **Insufficient evidence**
- **Source unavailable**

A reason is required. Supports/opposes also requires a passage. Its origin is explicit: the recorded excerpt (which may itself be a saved model finding), an exact passage from a ready saved-text snapshot, or a manually transcribed reference. Snapshot/excerpt quotations must occur in the selected saved text. A manually transcribed passage is not checked against a remote source.

Each save creates an assessment version with author/time, passage, origin and source-context metadata. Old assessments display the original claim text and version, including after a claim correction. An assessment does not silently change the original supports/opposes/context link. New claim versions require their own assessment; old judgments are not carried over as verified evidence. Unknown metadata remains visible. The latest judgment is included in the relevant claim's context for future generation; already captured inputs retain their earlier assessment or its absence.

These are human judgments, not an automatic fact-checking guarantee. Reading, recording and assessing evidence do not invoke a model, publish content, send messages or alter approvals.

## Optional public-text snapshot

**Fetch public text** is an explicit network action. It uses the existing website fetcher: public HTTPS, credential-free URL, public-address/DNS checks, pinned connection, redirect revalidation, a ten-second overall deadline, bounded response and text extraction. Scripts, logins and private addresses are not executed or accessed. PDFs and unsupported/compressed responses remain unavailable for this text-only workflow; review them manually when appropriate.

Saved snapshots retain status, time, final URL when successful, bounded plain text and its SHA-256 hash. A ready snapshot means readable text was obtained; it does not mean the source supports a claim. An unavailable attempt retains the original evidence and any earlier successful snapshot. Detailed network diagnostics are not exposed. Use **Read saved snapshot** without a new fetch.

Retries with the same request ID reuse the reserved attempt, including simultaneous requests. There is no background retry. A process interrupted after reservation may leave **pending or interrupted**; it is not treated as successful. A new explicit attempt requires at least one minute since the previous attempt for that evidence record. Bounds are 25 snapshots per evidence record and 500 per project. Existing snapshots remain readable when a bound is reached. Human assessment history is limited to 50 versions per evidence/claim-version pair and 2,000 assessments per project. These are storage/request bounds, not changes to AI research allowances.

Archive/deletion fences late fetch results: content finishing after the project becomes unavailable is not saved. Company authentication, stale-company checks, project ownership and normal same-origin write protection apply to assessment, fetch, snapshot reading, context reading and export.

## Review affected work

**Output context** shows three distinct states:

| State | Meaning |
| --- | --- |
| Needs context review | A captured thesis field, selected claim/version set or relevant human evidence assessment differs from current context. |
| Matches recorded context | Those captured values match. This is not verification of the output or customer demand. |
| Context unavailable | No complete captured input snapshot exists; current values are not substituted for missing history. |

Changes to customer, problem, offer, market, pricing assumptions or open questions show captured and current values. Claim/review changes have their own explanations. This is a conservative comparison of recorded generation context, not a semantic claim that every sentence or downstream asset actually uses the changed field. The list can include a run, saved stage, document, campaign and quotation from the same work; the count represents saved items, not distinct businesses.

Choose **Read original context** to inspect the saved thesis and claim/source snapshots as captured. New stage references identify their generation run. Older references are resolved only when a matching recorded run exists; incomplete references stay unknown. The project overview also links to affected work. A new thesis version with unchanged fields alone does not establish a substantive field change; changes in its selected claim context can still require review.

Warnings do not rewrite PDFs, campaign content, published versions, quotes, sent emails, receipts or approvals. They do not cancel or restart active research. Normal publication/sending controls retain their existing behavior. Decide what to revise explicitly; targeted regeneration and structured decision history remain separate tasks. Archive remains read only.

**Export knowledge** includes evidence metadata, assessment history and snapshot metadata/impact explanations alongside existing thesis/claim history. Full source snapshot text and original captured inputs can be inspected through their read controls; this JSON is not a replacement for the database backup or a public client report.

The additive `0024_evidence_review` migration creates companion metadata, assessment and source-snapshot tables. Existing records gain no invented year, region, units or assessment. Preserve the [usual consistent backup](BACKUP-RESTORE.md) before updating. See [validation evidence](../docs/EVIDENCE-REVIEW-VALIDATION.md).
