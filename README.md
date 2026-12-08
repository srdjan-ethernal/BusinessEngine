# BusinessEngine

BusinessEngine is a guided workspace for preparing and comparing businesses. **My business** includes Robot factory, Dropshipping, and Amazon referrals as sample projects. **New business** collects a project brief, then runs four stages: Product Market Fit, Go-To-Market, Marketing, and Sales.

The first server release adds persistent projects, authoritative stage progress, stored results and individual agent reasoning. The stages and all 24 agent assessments still use a deterministic **simulation provider**. No external AI, advertising, email, payment, or order services are connected. Earnings, demand signals, preorders and financial outcomes remain illustrative.

## Editions

- [Public browser demo](https://srdjan-ethernal.github.io/BusinessEngine/): a static GitHub Pages site. Projects and progress use that browser's `localStorage` and do not sync between devices.
- [Private server edition](https://forge-business-engine.srdjan149404.chatgpt.site): the existing owner-private Site. Signed-in users have separate persisted workspaces in D1. Access remains controlled by the Site's audience settings.
- **Local server:** Node.js 24 or newer with SQLite, running as a single-user development workspace on `127.0.0.1`.

The [marketing page](https://srdjan-ethernal.github.io/BusinessEngine/marketing.html) presents the workflow. The [investment brief](https://srdjan-ethernal.github.io/BusinessEngine/investment.html) describes product hypotheses, proposed milestones and an illustrative development budget. Its figures are planning examples, not commercial traction or an active fundraising offer.

## Run the local server

From this directory, with Node.js 24 or newer:

```sh
npm start
```

No dependency installation or API key is required. Open the URL printed by the server; the default is [http://127.0.0.1:4173](http://127.0.0.1:4173).

Set environment variables in your shell before starting when needed:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4173` | Local HTTP port |
| `BUSINESS_ENGINE_DB` | `data/business-engine.sqlite` under this project | SQLite database filename |

The server binds only to loopback and uses one local development identity. It is not a public multi-user authentication service. The `data/` directory and SQLite files are ignored by Git. Keep the database file to preserve the workspace between restarts.

The local process checks due jobs once per second, so stages continue while the browser is closed **as long as the server is running**. After a restart, persisted elapsed time lets due jobs recover.

## Persistence and stage behavior

Server mode stores business briefs, stage jobs, ranked ideas and each agent's score, reasoning, evidence and suggested next step. Selecting an average score opens those saved evaluations. Marketing retains its separate combined ranking: 40% agent average and 60% simulated market metrics.

The API owns stage transitions, validates stage dependencies and supports pause/resume. Parameter changes reset obsolete jobs and results. Optimistic revisions reject stale edits; job and operation tokens fence completions from an older brief. Records and queries are scoped to the signed-in user's identity.

An empty server workspace can import the browser portfolio available on that origin, or its sample businesses. This bootstrap does not overwrite an existing server workspace. Browser storage is separate for the GitHub demo, the private Site and localhost. Unsaved drafts and view preferences remain local.

The hosted Worker persists authoritative elapsed time and finalizes due work on the next authenticated API request. It does **not** have an always-on queue or autonomous AI orchestration yet. The local ticker and hosted request-driven recovery are different execution modes.

## Static demo

Open `index.html` directly, or serve this directory with any static HTTP server. The checked-in `runtime-config.js` sets `window.BUSINESS_ENGINE_API` to `null`, so static mode keeps the existing browser-local behavior and makes no backend requests.

The local server and hosted Worker serve a runtime configuration pointing to their same-origin `/api`. Server mode shows connection errors and retries rather than silently treating failed server writes as saved browser data.

## Verify

```sh
npm test
```

This runs the portfolio regression suite, API/SQLite integration tests, local HTTP server tests and server-client tests. Coverage includes independent projects, migration, background progress, restart recovery, pause/resume, owner isolation, validation, stale revisions, completion/reset races, stored reasoning and financial exports.

## Hosted build

For a self-hosted Ubuntu/Debian server, see [Hetzner installation and update instructions](deploy/README.md). The script pulls this repository, runs the authenticated Docker edition, and preserves its SQLite database between deployments. Use `--ip YOUR_PUBLIC_IPV4` for trusted HTTPS directly on the server IP, `--domain YOUR_DOMAIN` for domain HTTPS, or `--private` for an SSH tunnel.

In the managed Sites checkout, preserve the existing `.openai/hosting.json` `project_id`, declare `"d1": "DB"`, and omit `static` for the Worker deployment.

```sh
node scripts/build.mjs
```

The build embeds the static assets and portable API/engine into `dist/server/index.js`, then includes the hosting manifest and schema migrations from `drizzle/`. Sites provisions D1 and applies the committed migrations through its publishing workflow. Runtime secrets belong in Sites settings, never in source or browser assets. This release needs no external model secret.

Next work includes live agent orchestration with cost controls, attributable research, team collaboration, and customer validation. These capabilities are not provided by the current simulation.
