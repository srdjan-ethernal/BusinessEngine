# Agent review comparison

This implements the software portion of BE-016: inspect the differences hidden by an average and choose a focused reviewer panel. It does not establish that a smaller panel is equally useful; that comparison still requires a real pilot using the existing usage and pilot-observation tools.

## User workflow

1. In project parameters, optionally choose Customer discovery, Go-to-market or Delivery and risk, then click Apply panel. Each suggestion selects six existing roles. Opening the page or choosing a dropdown option alone changes no checkboxes or saved project data. Individual selection and Select all remain available.
2. Save the brief using the current workflow. Existing research still uses its existing confirmation/reset rules when its selected panel changes. Applying a suggestion never starts AI work itself.
3. Open any eligible average score in the wizard or results. Where perspectives differ shows range, population standard deviation, area summaries, all tied lowest/highest perspectives, their evidence and next validation action.
4. Filter by review area, search names/roles/reasoning/evidence/next actions, or sort by score. These controls affect the visible list only. They do not reweight the average, alter rankings or change the project panel.
5. Download all reviews (JSON) includes all available assessments and source references in that snapshot, regardless of filters. Saved provider/model identity, historical removed roles and original reasoning remain intact. Simulated output is explicitly identified.

Dispersion uses only finite numeric scores from 0 through 100. Missing or invalid scores are excluded with a notice. Fewer than two valid scores cannot support a comparison. Equal numerical scores do not establish agreement in reasoning. Dispersion is not a success probability, customer validation or a statistical confidence interval; roles using one model are not independent human reviewers.

## Validation

- `tests/evaluation-comparison.test.cjs`: known dispersion, tied extremes, zero/100 boundaries, invalid/missing scores, immutable sorting/search, escaping submitted text, unchanged historical exports and bound interactive controls.
- `tests/agent-roster-ui.test.cjs`: explicit-only panel application, six distinct current roles, unchanged saved configuration, manual selection and historical panels.
- Existing portfolio regression checks every wizard stage, unchanged scores, valid return routes and escaped custom business content.
- Full application test run: 682 passed, none failed. After refining demo reasoning search, all 15 comparison/roster UI tests and the portfolio regression passed again.
- The optional Worker bundle build could not run because this checkout has no `.openai/hosting.json`. No hosting configuration was fabricated; this check does not establish a deployment. JavaScript syntax checks passed.

No database migration, new dependency, external AI request, publishing or email delivery is introduced. The UI uses the existing authenticated evaluation endpoint and public simulation data separately. Production deployment and real customer-pilot acceptance are not claimed by these tests.
