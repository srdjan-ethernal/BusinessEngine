# Comparative pilots

The Node/Hetzner workspace includes **Comparative pilots** in the main navigation and project overview. It records a manual comparison of BusinessEngine and other tools. Opening this workspace, recording an output, reviewing it or exporting a report never invokes an AI provider, starts a competitor trial, publishes content or sends email. Static demo and Site editions without this capability show an availability notice.

## Run a comparison

1. Select a saved project and create a named pilot. Three starter cases are included: a new B2B business, an existing industrial business and a simple service. Replace assumptions with a useful brief before testing. For an existing business, supply a website and permitted business context.
2. Save each brief as a new version and confirm permission to share it. Permission starts unchecked. Do not include confidential customer data unless its use with the chosen external tools is permitted. Editing a brief preserves earlier versions and their outputs.
3. In **Prepare / identities**, register each tool with its exact product/model/configuration version. Give every tool the same three brief versions. The app does not submit briefs externally; collect the outputs yourself.
4. Paste or load the original plain-text output. Confirm the matching brief, record its date, source and provenance: real provider output, controlled test or manual copy. Record active human work separately from elapsed time. Record invoice or estimated costs with currency and source, or leave them unknown. Unknown cost or time is not zero. Outputs retain a SHA-256 content hash and append-only versions.
5. Ask reviewers to open **Blind review** before seeing the identities. The view uses aliases and hides other reviewers' ratings. Review the original output against its original brief and score all six criteria from 0 to 5, with a reason for each: evidence, decision usefulness, finance, execution, human effort and cost. Record active review minutes separately. Reviewers can correct their own review by saving another version.
6. In **Findings and reports**, write findings, development decisions and limitations. A report requires at least two identical tool versions with reviewed outputs for all three current brief versions. Save the report and download its JSON or Markdown. These are immutable snapshots; later changes require a new report.

Blinding is a review procedure. Company members can open the identities view, and output content or prior knowledge may disclose its origin. Use independent reviewers where practical. Reviews entered with visible identities are marked open rather than blind. This workflow does not promise independent or double-blind research.

## Interpreting reports

- A comparison selects the newest output for each tool and current case version, and the newest review by each reviewer for that output. It excludes tools without complete three-case coverage. Excluded output IDs and coverage gaps remain in the JSON snapshot.
- Each criterion first averages reviewers within a case, then gives each of the three cases equal weight. Extra reviewers on one case do not give that case more weight. These are human judgments, not probabilities of business success. There is no generated overall winner.
- Active output preparation and active review time are separate. Missing measurements are counted explicitly. Current selected measurements describe this comparison; they are not a complete ledger of all historical work or corrections.
- Known money is grouped by currency, with invoice and estimate amounts separated. No currency conversion or missing-price substitution is applied. Manual entries are not independently verified billing data.
- Changing a brief invalidates current coverage until the tools are retested. Previously saved reports remain readable and downloadable as historical snapshots. Report downloads expose identities and require the identities/report view.

The shipped starter cases and controlled QA data are not a completed competitive study. A real conclusion requires actual provider outputs, comparable versions, independent review where practical, and an honest account of missing evidence and cost.

## Retention and scope

Data belongs to the selected company and project. Authenticated company scope, normal project ownership and request protection apply to reads, exports and writes. Archived projects allow inspection but reject changes. Deleting a project removes its comparison data; archive it to retain the record.

Briefs, outputs, review corrections and reports retain their versions. Stable request IDs prevent a retried save from duplicating work; stale revisions require refresh. Exports contain the submitted text and review material, so share them only with intended recipients. Browser rendering treats submitted content as plain text.

Storage bounds per project/pilot are deliberate: 20 pilots per project; 12 tool versions, 36 outputs and 8 MB of output text per pilot; 220,000 characters and 600 KB per output; 25 brief versions per case, 25 review versions per reviewer/output and 25 reports per pilot. These bounds do not change research budgets or provider limits. Supported loaded files are UTF-8 `.txt`, `.md` and `.json`; there is no remote attachment fetch or automatic document execution.

See [validation evidence](../docs/COMPARATIVE-PILOTS-VALIDATION.md) and [backup inspection](BACKUP-RESTORE.md).
