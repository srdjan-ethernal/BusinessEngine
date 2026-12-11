# Gemini with Tavily research

Gemini is an alternative provider for real PMF on Node/Hetzner. Tavily retrieves public evidence; Gemini researches that evidence, writes the requested 1–100 business analyses with a saved PDF per proposal and requests assessments only from the project’s selected review agents (all 22 by default). GitHub Pages and the managed Worker remain simulations.

## Free quotas and account billing

The default generation model is `gemini-3.5-flash-lite`, which has limited free API quotas. Tavily's free plan currently includes 1,000 credits per month without a credit card; the app uses basic search, at one credit per successful search request. See [Google pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite), [Google quotas](https://ai.google.dev/gemini-api/docs/rate-limits) and [Tavily credits](https://docs.tavily.com/documentation/api-credits).

A clean run uses 108 Tavily basic searches and 749 Gemini generation requests. Your account may have tighter daily token or request limits, so a complete run may require quota resets. Completed work is checkpointed and can be resumed. Quota errors pause the job; the app never upgrades billing or substitutes another model, provider or simulated research.

Keep both accounts on their free plans to work within free quotas. The app cannot infer billing status from a key: paid accounts can charge according to their own settings. Local token/request limits are per run, not monthly dollar caps. Google's free-tier data handling differs from paid access; review its terms for your project and region before submitting private information.

This implementation uses Tavily rather than Google's native search grounding, which has separate pricing and restrictions on storing and reusing results. Google's search tools and search-result HTML are not used by this persistent research workflow.

## Configure the server

Create a Gemini key in [Google AI Studio](https://aistudio.google.com/api-keys) and a search key in the [Tavily dashboard](https://app.tavily.com/). Keep both private: do not send them through chat, put them in source code or enter them as command arguments.

After connecting to the Hetzner server by SSH, update the app:

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh --ip 5.222.85.53
sudo bash /opt/businessengine/deploy/configure-ai.sh --provider gemini
```

Enter both keys at the hidden prompts. The helper checks Gemini model metadata and Tavily account access with read-only requests, without generation or search. It writes root-only `/etc/businessengine/ai.env` and restarts the app. A rejected key preserves the previous configuration; a failed restart restores it. These checks do not prove sufficient daily quota or guarantee free usage.

The setup helper supports both legacy `AIza` credentials and longer authorization keys such as `AQ.` keys. It removes surrounding clipboard whitespace or one matching pair of quotes and validates access with Google, without assuming a fixed key prefix. Paste the complete key value, rather than an environment-variable assignment. If an older installation prints `A valid Gemini key is required; configuration was not changed`, update the app with the installer above before trying again: both the setup script and the checker inside the Docker image need the fix. See [Google's current key types](https://aistudio.google.com/docs/api-key).

Open a business and choose **Start real research**, or confirm a new run with **Run real PMF again**. Completed outputs keep their original OpenAI/Gemini/simulation labels. Paused work from a different provider or model must be explicitly restarted to prevent mixing results.

Each new real PMF run automatically prepares a detailed analysis for every one of the 100 proposals: TAM/SAM/SOM, customers, competition, risks and mitigations, budget and scenarios, operations and a work plan. PDF pages are generated from the actual content without a fixed page count. **Open plan → View detailed analysis** reads the saved sections; **Download PDF** downloads the stored PDF without another AI request. Older completed plans are kept as originally generated and need a new explicit real PMF run to gain detailed PDFs. Static and simulated editions do not claim to contain researched PDFs.

Writing 100 separate documents can take hours or longer. Document chapters and completed PDF artifacts are durable checkpoints. Opening the browser again, pausing or restarting the server does not repeat successfully saved work. Existing explicit request/token limits are preserved on update and may need to be raised for the larger workflow; hitting a limit pauses rather than discards work.

The server automatically tries **Resume real research** every 20 minutes after a real run pauses because of an error, including existing failed real runs after an update. The next attempt is shown in the browser, while the manual resume button remains available. This works with the browser closed while the server is running. An overdue attempt runs once after server downtime, without replaying missed intervals. **Pause research** or **Pause automatic retries** stops the cadence until you resume manually. Completed runs, drafts and simulated stages are not started automatically. Saved work and request/token limits are retained; retries never raise limits, restart research or switch providers/models. Quota, key, model-access and budget issues may still require account or server changes.

PMF chapter citation recovery supplies the exact invalid source IDs and the proposal-specific allowlist to the model. Founder inputs such as `brief` and `concept` are not external citations. Recovery retains accepted chapters, research, saved PDFs and the existing request/token ledger. After three invalid-citation answers for the same chapter, automatic retries stop with an explicit error; manual Resume remains available. The count is saved across server restarts. Older unfinished drafts receive these correction instructions on their next attempt without restarting PMF.

## Limits and recovery

If an older log reports HTTP 400 with a schema constraint having too many states, update the app and resume the existing run. Gemini receives simplified schemas with large array/numeric bounds expressed as descriptions and source URLs supplied as evidence rather than URL enums. Plan writing retains only two small structural minima: 3 risks and 2 validation experiments per plan. The server still validates the original complete schema, counts, financial bounds and retrieved citations before saving results. Existing successful tasks and Tavily search checkpoints remain reusable; this change does not require restarting research or changing the model/key.

Plan-writing prompts explicitly require 3–8 risks with mitigations per plan, along with the other required array counts. If a completed Gemini plan response fails schema validation, the client makes at most one corrective generation using the original evidence and up to 40 independent validation issues across all five plans, including actual and required array counts. This avoids correcting risks while overlooking insufficient validation experiments. Diagnostics contain field paths and requirements, without generated private values. Both calls have separate log entries, request reservations and token accounting within the existing limits. Invalid corrections pause the run without saving incomplete plans; HTTP failures, truncated answers, citation errors, cancellation and logging failures do not trigger this correction. Resume retains completed research, concepts and plan batches.

Defaults are 1,000 external requests, 12,000,000 accounted/reserved model tokens per PMF run, and one concurrent task. Eight global research tasks and 100 proposal-specific research tasks each use Tavily search followed by Gemini structured extraction. The complete workflow has 749 logical tasks and 857 external requests before retries. Each successful search has a durable checkpoint, so extraction failures do not repeat it.

If research pauses, **Last failed attempt** records the failed task, safe error category, time and consecutive attempt count. These details survive **Pause automatic retries** and a server restart. Failures from older versions cannot be reconstructed after their error was cleared; resume once after updating to record the next failure. The interface also shows the exact saved-task count, including progress below 1%.

Executed queries are recorded directly from Tavily, and extracted citations are constrained to retrieved URLs. Research extraction requests concise output. If Gemini explicitly reports that its response was cut off at the output limit, the next authorized resume increases only that unfinished task's response allowance, up to four times its original allowance and at most 32,000 tokens. The existing run request/token budget still applies. Saved work and successful searches are reused; a format or quota error does not trigger a larger response allowance.

To raise a limit while retaining both keys and other settings:

```sh
sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 16000000 --max-requests 1200
```

`--keep-key` recognizes the provider and preserves unspecified model, request, token, concurrency and role-model settings. Switching providers requires the other provider's credentials; changing models requires a PMF restart. The prior configuration remains in `/etc/businessengine/ai.env.previous`; treat both files as sensitive.

For local Node, set these process environment variables. The server does not load `.env` files automatically:

```dotenv
BUSINESS_ENGINE_PMF_PROVIDER=gemini
GEMINI_API_KEY=YOUR_PRIVATE_GEMINI_KEY
TAVILY_API_KEY=YOUR_PRIVATE_TAVILY_KEY
GEMINI_SEARCH_PROVIDER=tavily
GEMINI_PMF_MODEL=gemini-3.5-flash-lite
GEMINI_PMF_MAX_REQUESTS=1000
GEMINI_PMF_MAX_TOKENS=12000000
GEMINI_PMF_CONCURRENCY=1
```

Optional `GEMINI_RESEARCH_MODEL`, `GEMINI_PLANNING_MODEL` and `GEMINI_EVALUATION_MODEL` select models for each task type. Tavily receives the industry, target region, research area and public keywords for non-default innovation/diversity preferences. Proposal-specific searches also add a filtered offer label: tokens copied from the project name, founder strengths, notes, URLs and capital amount are excluded. The full founder brief still goes to Gemini for analysis and writing. The selected innovation level and idea diversity explicitly guide research, concepts, plan writing and specialist reviews. Source snippets are treated as untrusted evidence. Citations must use actual returned public URLs; invented references fail validation.

Tests mock both services and consume no real search credits or model tokens. A live run still needs validation with your own accounts after setup.
