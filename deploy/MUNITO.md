# Munito EU with Tavily research

Munito is an alternative provider for real PMF on Node/Hetzner. The connector writes the requested 1–100 detailed analyses with a saved 24-page PDF per proposal, then saves one assessment per selected review agent per plan (all 22 roles by default). GitHub Pages and the managed Worker remain simulations.

Inference is pinned to `https://api.eu.munito.ai/inference/v1`; the connector does not use the global host. Munito documents this host for EU processing. Tavily is a separate public-search service with its own processing terms, so the whole research workflow is not represented as exclusively EU processing. See [Munito regions](https://docs.munito.ai/regions).

## Configure the Hetzner server

Create a key in the [Munito console](https://console.munito.ai/) and a search key in the [Tavily dashboard](https://app.tavily.com/). Keep both private; enter them only at the hidden server prompts.

Update the app before running the new configuration helper:

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh --ip 5.222.85.53
sudo bash /opt/businessengine/deploy/configure-ai.sh --provider munito
```

The helper checks the selected model against the EU model list and checks Tavily account access with read-only requests. These checks consume no generation tokens or search credits; they do not prove enough quota for a complete run. It saves root-only `/etc/businessengine/ai.env` and restarts the app. Rejected credentials leave the previous settings in place; a failed restart restores them. The previous file is retained as `/etc/businessengine/ai.env.previous`; both files contain secrets.

The default model is `qwen/qwen3.8-27b`. To choose another accessible model that supports structured JSON output, pass its exact model ID:

```sh
sudo bash /opt/businessengine/deploy/configure-ai.sh --provider munito --model qwen/qwen3.8-27b
```

The optional `@eu-provider` model suffix requires separate activation by Munito for your organization and suitable model capacity. The helper does not activate it. Without it, inference still uses the EU host; it does not claim to restrict GPUs to EU-owned companies. See [Munito's EU providers region](https://docs.munito.ai/regions#eu-providers).

Open Product Market Fit and choose **Start real research**. To replace an existing result, use **Run real PMF again**. Provider/model changes require an explicit new run; saved outputs retain their original provider identity. No model, provider or simulation fallback is selected automatically.

## Quotas and recovery

Munito currently offers free inference after phone verification, subject to available capacity. Free limits are model-specific daily token caps; input, cached input and output tokens count. Daily caps reset at 00:00 UTC. Check your own account and [current rate limits](https://docs.munito.ai/rate-limits) before starting. Paid credits and optional automatic top-up have separate billing; this helper never purchases credits, enables top-up or changes an account tier. See [Munito pricing](https://docs.munito.ai/pricing).

Tavily uses its own credits and quotas. The app uses basic search. A clean detailed-document run has 749 model tasks plus 108 Tavily searches, or 857 external requests before retries. Defaults are 1,000 external requests, 12,000,000 accounted/reserved model tokens per run and one concurrent task. These local limits are not a monthly dollar cap and do not establish account billing status. A large run can span multiple quota resets.

Completed tasks, successful searches, document chapters, PDFs and assessments are saved. A failed extraction reuses its saved search results. Quota, capacity and other failures pause research. The server tries to resume failed real research every 20 minutes while running; the manual **Resume real research** button stays available. **Pause research** or **Pause automatic retries** stops automatic attempts until you resume manually. Retries retain limits and the original provider/model.

To change limits while retaining keys and unspecified settings:

```sh
sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 16000000 --max-requests 1200
```

## Local Node configuration

Set process environment variables before starting Node; `.env` files are not loaded automatically:

```dotenv
BUSINESS_ENGINE_PMF_PROVIDER=munito
MUNITO_API_KEY=YOUR_PRIVATE_MUNITO_KEY
TAVILY_API_KEY=YOUR_PRIVATE_TAVILY_KEY
MUNITO_SEARCH_PROVIDER=tavily
MUNITO_PMF_MODEL=qwen/qwen3.8-27b
MUNITO_PMF_MAX_REQUESTS=1000
MUNITO_PMF_MAX_TOKENS=12000000
MUNITO_PMF_CONCURRENCY=1
```

Optional `MUNITO_RESEARCH_MODEL`, `MUNITO_PLANNING_MODEL` and `MUNITO_EVALUATION_MODEL` select separate task models. The inference host is fixed in code and cannot be redirected through an environment setting.

The full saved founder brief is sent to Munito for analysis and writing. Tavily receives filtered public research queries based on industry, market, research topic and ideation settings. Proposal-specific searches add filtered public offer terms. Research excludes private databases and paywalled evidence. Source snippets are treated as untrusted input and citations must identify retrieved URLs. Stages 2–4 remain simulations; financial figures are assumptions and forecasts.

Automated checks mock both services; no real credentials are used in tests. A live run requires your own accessible model, keys and account quotas.
