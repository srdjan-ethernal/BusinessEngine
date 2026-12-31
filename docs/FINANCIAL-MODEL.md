# Financial model and scenarios

This is the first software delivery of BE-025 and BE-026: a narrow, reproducible financial planning workbook per project. It is separate from the existing provider-usage budgets and the Sales receipt ledger. It does not reconcile actual performance (BE-027), perform accounting or generate financial advice.

## Workflow

1. Open a saved project and choose **Financial scenarios**, either in its header or the saved-work area. No completed research stage or AI configuration is required.
2. Enter a title, currency (EUR, USD or GBP), first model month and 1–24 month horizon. Optionally link an exact saved thesis version and a current candidate. The same assumptions apply for every month within one scenario.
3. Fill the Base, Downside and Upside inputs: price per unit, variable cost per unit, units per month, fixed monthly operating costs, initial capital expenditure, opening cash and payment delay in whole months. Each assumption retains its unit, period, origin and a source/uncertainty note. Origins describe how an input was recorded; they do not verify it.
4. Optionally import a selected candidate's saved plan into the base case. This requires EUR, matching the saved plan's denomination. Price, variable cost, fixed costs and whole monthly units are eligible. Plan-derived inputs are labelled model estimates; simulated plans retain an explicit simulation source note. Amounts are visibly rounded to two decimals. Missing, negative or out-of-range values are skipped. Total initial investment is not classified as capital expenditure: capex, opening cash and payment timing remain explicit user inputs. Other scenarios are unchanged until the user chooses **Copy current base inputs** or edits them.
5. **Preview calculations** makes a local server calculation without saving a version. Typing during an in-flight preview prevents that old response from replacing the newer inputs. Results include the scenario comparison, projected cash chart, monthly tables, warnings and one-input-at-a-time sensitivity stresses.
6. Record a reason and **Save new version**. Each save retains the normalized inputs, calculation outputs, calculator version, author, time and captured thesis/candidate context. The financial revision is independent of research checkpoints and project brief revisions. Existing historical results are read from storage, not silently recalculated.
7. Choose a saved version and download its JSON or CSV. JSON retains the context and all calculation results; CSV includes assumption provenance, monthly values, summary metrics, sensitivity results and scope notes. Money is expressed as integer minor units in the files (for example, 12345 means EUR 123.45). Missing ratios and undefined break-even thresholds stay null/blank, not zero.

Reloading or choosing another saved version replaces unsaved form inputs. There is no automatic form refresh from the background workspace poll. The public demo shows an explanatory message without calling company APIs. Archived projects retain reads/downloads; saves are blocked.

## Calculation contract (version 1)

- Monthly revenue = price × units. Variable cost = unit variable cost × units. Operating profit = revenue − variable cost − fixed operating costs.
- A sale is recognized in its model month; receipts arrive in full after the specified delay (0–12 whole months). There are no receipts from sales before the first model month.
- Variable and fixed costs are paid in the sale month. Initial capex is paid once, in the first model month. Closing cash = prior cash + receipts − operating costs − capex. Opening cash is a balance, not revenue or profit.
- Closing receivables = cumulative modeled sales − cumulative modeled receipts. Amounts still uncollected at the horizon are shown explicitly.
- Unit break-even = fixed costs ÷ positive unit contribution, rounded up. A zero/negative contribution has no finite threshold in this model. Revenue of zero has an undefined operating margin. Negative cash is distinct from an accounting loss.
- Funding gap = the absolute negative minimum cash balance, or zero. It describes the extra opening cash needed under the entered assumptions, without borrowing costs. The first negative cash month is shown when one occurs within the horizon.
- Sensitivity independently changes base price, units, variable unit cost or fixed costs by −20%, 0%, +20%, rounding to the nearest whole input unit. All other base inputs stay fixed. These stresses and the scenario names have no assigned probabilities. Zero inputs remain zero.

All supported monetary calculations use safe integer minor units. There is no growth ramp, seasonality, bad debt, inventory timing, opening receivables, exchange rate, interest, financing, tax/VAT or depreciation model. Operating profit excludes capex/depreciation and is not a full accounting measure. No projections are labelled realized revenue, verified receipts or validated demand.

## Storage and API

Additive schema: `project_finance` and `project_finance_versions`; the Node SQLite initializer installs them automatically on restart. `drizzle/0028_project_finance.sql` matches the canonical schema and is registered in the migration journal. Backups include both tables; deleting a project cascades only its financial history. There is no new dependency, environment variable or provider credential.

Authenticated routes under `/api/businesses/:id/finance`:

| Method | Suffix | Behavior |
| --- | --- | --- |
| GET | (none) | Current version, history metadata, scoped candidate/thesis references and definitions |
| POST | `/preview` | `{data}` → normalized model and deterministic results; no writes |
| POST | `/versions` | `{requestId, expectedRevision, data, changeReason}` → new saved version |
| GET | `/versions/:version` | Exact stored version, including historical results/context |
| GET | `/export?version=N&format=json` | One stored snapshot with schema identifier and definitions |
| GET | `/export?version=N&format=csv` | JSON envelope `{filename,csv}` used by the browser to download CSV |

Every route uses existing company/session scope and same-origin rules. Actor identity comes from the server. Saves use an atomic revision comparison, stable request identity and an in-transaction archive check; concurrent writers cannot overwrite a version. Replaying the same successful save reads its previous result. A reused identifier with changed content is rejected. Source references are recorded text, never fetched or executed. Formula-like CSV text is neutralized; genuine signed numeric calculations remain numeric values.

## Verification and limits

- Full application run: **703 passed, zero failed/skipped**, plus the standalone portfolio regression. After refining candidate imports to avoid classifying total investment as capex and completing Docker asset coverage, all **9 focused UI/authenticated HTTP/packaging checks passed again**.
- Calculation checks cover known hand-computed monthly results, year boundaries, delayed/instant receipts, zero sales/cash, negative contribution, delay beyond the horizon, exact integer bounds, sensitivity reproducibility, unchanged input objects and CSV result/provenance parity.
- Service checks cover tenant/project isolation, trusted authors, foreign context references, replay/conflicts, concurrent writers, archive races, persistence across SQLite reopen, project deletion cascades and no changes to business/job/provider/Sales records.
- An authenticated SaaS HTTP journey covers login, stale company scope, same-origin rejection, a captured thesis and candidate, later upstream edits, exact historical exports and authenticated/public-demo asset availability. All inputs are synthetic; no external model, actual customer, receipt, post or message is involved.
- UI checks exercise exact cent parsing, escaping, late-response guards, public-demo isolation, local previews, retry identity, duplicate-save prevention, explicit plan import and archived downloads. Migration parity/repeatability, existing upgrade preservation, backup inspection and portfolio checks pass.
- The Docker asset contract check verifies that served assets are included by the image's copy instructions. It is not a Docker image build or a deployment test. Manual browser visual acceptance and a live Hetzner rollout were not performed for this delivery. The optional Worker bundle still requires the existing, absent `.openai/hosting.json` binding; no hosting configuration was fabricated.
