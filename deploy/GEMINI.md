# Gemini with Tavily research

Gemini is an alternative provider for real PMF on Node/Hetzner. Tavily retrieves public evidence; Gemini researches that evidence, writes 100 full business plans and requests 22 role-specific AI assessments per plan. GitHub Pages and the managed Worker remain simulations.

## Free quotas and account billing

The default generation model is `gemini-3.5-flash-lite`, which has limited free API quotas. Tavily's free plan currently includes 1,000 credits per month without a credit card; the app uses basic search, at one credit per successful search request. See [Google pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite), [Google quotas](https://ai.google.dev/gemini-api/docs/rate-limits) and [Tavily credits](https://docs.tavily.com/documentation/api-credits).

A clean run uses eight Tavily basic searches and 249 Gemini generation requests. Your account may have tighter daily token or request limits, so a complete run may require quota resets. Completed work is checkpointed and can be resumed. Quota errors pause the job; the app never upgrades billing or substitutes another model, provider or simulated research.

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

Open a business and choose **Start real research**, or confirm a new run with **Run real PMF again**. Completed outputs keep their original OpenAI/Gemini/simulation labels. Paused work from a different provider or model must be explicitly restarted to prevent mixing results.

## Limits and recovery

Defaults are 320 external requests, 8,000,000 accounted/reserved model tokens per PMF run, and one concurrent task. Each research task uses Tavily search followed by Gemini structured extraction. The complete workflow has 249 logical tasks and 257 external requests before retries. Each successful search has a durable checkpoint, so extraction failures do not repeat it.

To raise a limit while retaining both keys and other settings:

```sh
sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 10000000
```

`--keep-key` recognizes the provider and preserves unspecified model, request, token, concurrency and role-model settings. Switching providers requires the other provider's credentials; changing models requires a PMF restart. The prior configuration remains in `/etc/businessengine/ai.env.previous`; treat both files as sensitive.

For local Node, set these process environment variables. The server does not load `.env` files automatically:

```dotenv
BUSINESS_ENGINE_PMF_PROVIDER=gemini
GEMINI_API_KEY=YOUR_PRIVATE_GEMINI_KEY
TAVILY_API_KEY=YOUR_PRIVATE_TAVILY_KEY
GEMINI_SEARCH_PROVIDER=tavily
GEMINI_PMF_MODEL=gemini-3.5-flash-lite
GEMINI_PMF_MAX_REQUESTS=320
GEMINI_PMF_MAX_TOKENS=8000000
GEMINI_PMF_CONCURRENCY=1
```

Optional `GEMINI_RESEARCH_MODEL`, `GEMINI_PLANNING_MODEL` and `GEMINI_EVALUATION_MODEL` select models for each task type. Tavily receives the industry, target region, research area and public keywords for non-default innovation/diversity preferences; the full founder brief goes to Gemini. The selected innovation level and idea diversity explicitly guide research, concepts, plan writing and specialist reviews. Source snippets are treated as untrusted evidence. Citations must use actual returned public URLs; invented references fail validation.

Tests mock both services and consume no real search credits or model tokens. A live run still needs validation with your own accounts after setup.
