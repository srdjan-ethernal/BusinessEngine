# Enable real Product Market Fit research

Real PMF is available on the Node/Hetzner server. GitHub Pages and the managed Worker remain demos. A new Hetzner deployment selects the real provider but blocks starting PMF until an API key is configured. Existing sample results retain their simulation labels.

This page describes OpenAI. For Google's provider, see [Gemini setup](GEMINI.md), including its Tavily research key and free-tier limits. Use `--provider openai` when switching back from Gemini; provider or model changes require an explicit PMF restart.

## 1. Create an API project and key

Sign in to the [OpenAI API platform](https://platform.openai.com/). Configure [API billing](https://platform.openai.com/settings/organization/billing/overview) for your API organization, then create a project API key in [API keys](https://platform.openai.com/api-keys). Keep the key private; do not paste it into chat, GitHub, browser code or a shell command. API billing is separate from a ChatGPT subscription. See [OpenAI billing guidance](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) and the [API quickstart](https://developers.openai.com/api/docs/quickstart).

You configure billing in your own account. The application does not purchase credits or automatically start a paid job during installation.

## 2. Update the server

Connect to the Hetzner server by SSH and fetch the latest installer. Downloading it first ensures the installer itself knows about the new AI configuration file.

```sh
curl -fsSL https://raw.githubusercontent.com/srdjan-ethernal/BusinessEngine/main/deploy/hetzner.sh -o /tmp/businessengine-hetzner.sh
sudo bash /tmp/businessengine-hetzner.sh --ip 5.222.85.53
sudo bash /opt/businessengine/deploy/configure-ai.sh
```

Enter the key at the hidden prompt. The helper checks model access using a read-only API request, saves `/etc/businessengine/ai.env` with root-only permissions, then recreates the app container. A rejected key leaves existing settings unchanged. A failed app restart restores the previous settings. The access check does not prove that billing credit or sufficient rate limits are available; generation errors pause the job with a message in the app.

Do not enter the API key in the website. It remains on the server and is never sent to the browser. The deployment preserves `ai.env` during future updates. The helper keeps the previous configuration in `/etc/businessengine/ai.env.previous`; both files are sensitive. Other server administrators with root or Docker access can access these credentials.

## 3. Start research explicitly

Open your business on the server and save its brief: industry, available capital, target market, founder strengths and constraints. In Product Market Fit, choose **Start real research**. For an existing demo result, use **Run real PMF again**; the confirmation explains that later results are reset.

Industry is free text and new projects default to Europe. Choose an innovation level and idea diversity before starting: these selections guide the research, the range of 100 proposals, detailed plans and all specialist assessments. A concentrated request still requires distinct proposals; a wide request remains within the saved industry, region and capital constraints. Novelty is a target to assess, not proof that a proposal is unprecedented or an automatic scoring bonus.

The job researches eight areas, writes 100 detailed plans and evaluates every plan from 22 specialist AI roles. Each plan includes implementation, RACI, financial assumptions, risks, validation experiments and retrieved source references. Clicking an average score opens the individual assessments with model identity, evidence and concise reasoning summaries. The roles use the same configured model by default; they are not 22 separate people or model providers.

Progress shows completed research tasks, plans and assessments. You can leave the browser while the server works. Pause/resume and server restarts reuse saved checkpoints. Editing the brief or explicitly restarting PMF discards obsolete results and starts fresh work. Completed external requests may still be billed when paused, and an interrupted request whose result was not saved may need to be repeated.

Stages 2–4 remain clearly labeled simulations and retain the real PMF plan content. Forecast revenue, profit and payback are calculated from stated assumptions, not observed earnings. Research covers accessible public sources; private databases, paywalls and actual customer interviews are outside this integration.

## Usage limits and troubleshooting

Defaults are `gpt-6.1-terra`, three concurrent requests, at most 300 requests and 8,000,000 accounted/reserved tokens per research run. A clean run has 249 model tasks, including eight web-research tasks and 220 review batches. Retries consume the limits. These are request/token controls, **not a guaranteed currency spending cap**; web-search charges, provider accounting and interrupted requests also affect cost. Review [current API pricing](https://developers.openai.com/api/docs/pricing) and account usage before starting. A new API account may have rate limits that prevent a full run; no completion time or cost is guaranteed.

If the app pauses at its budget, inspect account usage first. To retain the key and change limits:

```sh
sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 10000000 --max-requests 400
```

Then resume the paused stage. Limits update on resume; completed tasks are reused. A model change requires an explicit PMF restart. Available options are shown by `--help`; `--concurrency 1` can reduce simultaneous load. Rate-limit or account-quota errors pause work rather than generating simulated replacements.

Successful tests use mocked API responses. Live activation and a paid end-to-end run must be checked after your own key, model access and API billing are configured.
