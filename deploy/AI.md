# Enable real Product Market Fit research

Real PMF is available on the Node/Hetzner server. GitHub Pages and the managed Worker remain demos. A new Hetzner deployment selects the real provider but blocks starting PMF until an API key is configured. Existing sample results retain their simulation labels.

This page describes OpenAI. Alternative providers are covered in [Gemini setup](GEMINI.md) and [Munito EU setup](MUNITO.md), including their Tavily research keys and free-tier limits. Use `--provider openai` when switching back; provider or model changes require an explicit PMF restart.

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

The job researches eight areas, writes the requested 1–100 compact ranking summaries, then researches each proposal’s specific market and competitors and expands it into a detailed analysis and a saved PDF before specialist reviews. Each document includes TAM/SAM/SOM definitions, calculations and evidence gaps; customer and competitor analysis; positioning, technology and go-to-market; budget and financial scenarios; implementation milestones, work packages and RACI; risks, mitigations, validation experiments and retrieved source references. Market estimates must distinguish cited evidence from assumptions. Every plan receives assessments from 22 specialist AI roles. Clicking an average score opens the individual assessments with model identity, evidence and concise reasoning summaries. The roles use the same configured model by default; they are not 22 separate people or model providers.

Open a saved plan and choose **View detailed analysis** to read all sections or **Download PDF** to retrieve the stored document. Opening or downloading never starts generation. Existing completed results remain unchanged and may only contain a compact plan; a new real PMF run is required for the detailed PDFs.

Progress shows completed research tasks, plan summaries, saved PDF analyses and assessments. Writing 100 documents can take hours or longer. You can leave the browser while the server works. Pause/resume and server restarts reuse saved checkpoints. Editing the brief or explicitly restarting PMF discards obsolete results and starts fresh work. Completed external requests may still be billed when paused, and an interrupted request whose result was not saved may need to be repeated.

When a real PMF run pauses after an error, the server attempts **Resume real research** every 20 minutes, including for already failed real runs after an update. The next attempt appears in the saved progress view, and the manual resume button remains available. The server must be running; the browser can be closed. After downtime, an overdue run gets one attempt rather than a burst of missed attempts. **Pause research** and **Pause automatic retries** stop automatic attempts until a manual resume. Completion, deletion and parameter resets stop the old schedule. Retries reuse checkpoints and existing limits; they do not raise a budget, restart the run or change its provider/model. Configuration or budget problems still require correcting the server settings.

PMF chapter citation recovery supplies the exact invalid source IDs and the proposal-specific allowlist to the model. Founder inputs such as `brief` and `concept` are not external citations. Recovery retains accepted chapters, research, saved PDFs and the existing request/token ledger. After three invalid-citation answers for the same chapter, automatic retries stop with an explicit error; manual Resume remains available. The count is saved across server restarts. Older unfinished drafts receive these correction instructions on their next attempt without restarting PMF.

Stage 2 now supports real Go-To-Market research for selected real PMF plans, using the same provider and keys. Open Go-To-Market and choose **Start GTM research**. Strategies, draft website/email/social copy, catalogues and selected-agent reviews are saved with separate stage-specific budgets and checkpoints. Pauses after errors resume every 20 minutes. **Run GTM again** retains all completed PMF documents and scores. Stage 3 now prepares websites and organic social campaigns for real GTM candidates, using the same AI connector. Social publishing requires a separate Postiz connection and campaign approval; see [Marketing setup](MARKETING.md). The Node edition provides an owner-recorded Sales CRM after Marketing or supplied Sales inputs; see [Sales workflow](SALES.md). Earlier demo Sales results retain their simulation labels. Forecast revenue, profit and payback are calculated from stated assumptions, not observed earnings. The full saved founder brief is sent to the configured AI provider. Research covers accessible public sources; private databases, paywalls and actual customer interviews are outside this integration.

## Usage limits and troubleshooting

Defaults are `gpt-6.1-terra`, three concurrent requests, at most 900 requests and 12,000,000 accounted/reserved tokens per research run. With the default 100 plans and all 22 agents, a clean detailed-document run has 749 model tasks: eight global research tasks, one concept-generation task, 20 summary-writing tasks, 100 proposal-specific research tasks, 400 detailed-document chapter tasks and 220 review batches. Retries consume the limits. These are request/token controls, **not a guaranteed currency spending cap**; web-search charges, provider accounting and interrupted requests also affect cost. Review [current API pricing](https://developers.openai.com/api/docs/pricing) and account usage before starting. A new API account may have rate limits that prevent a full run; no completion time or cost is guaranteed.

If the app pauses at its budget, inspect account usage first. To retain the key and change limits:

```sh
sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 16000000 --max-requests 1200
```

Then resume the paused stage. Existing explicitly configured lower limits are preserved during an app update and can pause the larger workflow until adjusted. Limits update on resume; completed tasks and document chapters are reused. A model change requires an explicit PMF restart. Available options are shown by `--help`; `--concurrency 1` can reduce simultaneous load. Rate-limit or account-quota errors pause work rather than generating simulated replacements.

Successful tests use mocked API responses. Live activation and a paid end-to-end run must be checked after your own key, model access and API billing are configured.
