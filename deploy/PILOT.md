# Project overview, saved work and pilot measurements

The Node/Hetzner workspace adds a **Project overview · Next action** panel to each business overview and wizard stage. It points to the saved brief, active or paused process, Marketing review, Sales workspace, or completed results. Archived projects offer saved results and require restoration before continuing. “Project team” identifies the responsible workspace; individual task assignment is a later backlog item.

**Saved work and pilot measurements** is available from the same panel:

- **Browse saved work** reads accepted research, business plan batches, accepted analysis chapters, GTM strategies, Marketing drafts and saved role assessments while the rest of the stage runs. Lists contain 40 items per page. Open a checkpoint as a readable draft or download its JSON. Validated, persisted plan PDFs can be downloaded before all role reviews finish.
- **Record pilot observation** records a useful result, decision, completed market test or manual assistance. Select the stage and project use: internal pilot, customer project, simulated exercise, or unclassified. Manual help records 1–1,440 minutes; the other observations do not represent active work time. Record a short outcome rather than credentials or customer contact details.
- **Export pilot measurements** downloads JSON with timestamps, stage transitions, source labels, observations, intervention count and minutes, and counts of recorded decisions and tests. It does not copy provider payloads, lead lists or quote contents. Notes are explicitly entered by the user.

“First useful result” is the earliest explicit user observation, measured from project creation. It is not inferred from the first API response or document save. Automatic transitions record start, pause, preparation and completion when those actions commit. Existing Sales workspace timestamps are reused. For older stages without an observed start, the start remains unknown. Stage history can span restarts; it is not a measure of active human effort or billable provider time.

Exports distinguish the provider/source from the user-declared purpose. `declaredUsage` retains the selection; `usage` treats observations recorded against simulation as simulation regardless of that selection. `usageCounts` groups these effective classifications. Unclassified events are not customer evidence. Historical observations keep their original source even if later stages use another provider.

The activity cards show the last recorded task, last accepted checkpoint and last activity time in Europe/Belgrade. An inactivity notice after ten minutes does not claim a provider request has failed. The existing Pause/Resume controls and 20-minute automatic retry rules remain in place. Manual pauses and archives do not enable automatic research.

## Stored data and API

Migration `0020_project_pilot_events` adds `project_pilot_events` and `project_stage_events`. SQLite creates these additive tables on startup; existing project records, sessions, checkpoints, documents and scores are retained. Both tables belong to the company/project and cascade only when the project is deleted. Archived measurements remain readable.

Authenticated company-scoped endpoints, below `/api/businesses/:id`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/insights` | Activity metadata and pilot measurements |
| GET | `/saved-work?offset=0` | Current-run accepted checkpoint/PDF metadata |
| GET | `/saved-work/artifact?runId=…&key=…` | Accepted structured checkpoint |
| GET | `/saved-work/artifact?runId=…&ideaId=1` | Saved, validated plan PDF |
| POST | `/pilot/events` | Explicit user observation |
| GET | `/pilot/export` | Project measurement export |

Observation fields: stable `id` (8–96 safe identifier characters), `kind` (`useful_result`, `decision`, `experiment_completed`, `manual_intervention`), `stage` (0–4), optional `minutes`, `note` (up to 1,000 characters), and `usage` (`unclassified`, `internal_pilot`, `customer_project`, `simulation`). Repeating an identical ID/payload is safe. Reusing an ID with different content returns a conflict. The authenticated host supplies the actor, never the body.

Reads do not start or resume research. Artifact access is limited to the current input-compatible run; obsolete and superseded run IDs cannot be used as an archive browser. Raw search responses, unvalidated drafts and recovery payloads are excluded. Existing completed-document publication routes keep their original completion checks.

The public `/demo/` and GitHub Pages edition remain local simulations. Their server checkpoint/measurement buttons are disabled. The portable Worker edition reports this feature as unavailable; the full implementation uses the Node/Hetzner server.

## Terminology and verification

The first stage is **Opportunity research / PMF preparation**. Completing it establishes that research and model assessments were saved, not product–market fit. Forecasts remain assumptions, simulated orders remain examples, and Sales receipts remain owner-recorded amounts rather than profit.

See the [implementation validation record](../docs/PILOT-VALIDATION.md) for controlled workflow coverage and the outstanding real-provider pilot.
