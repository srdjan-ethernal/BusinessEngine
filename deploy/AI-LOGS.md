# AI communication logs

Open **AI logs** in the main navigation, or **View AI logs** inside Product Market Fit to filter the page to that project. Logs are available in the Node/Hetzner workspace. Static previews do not generate external requests or provide a server log history.

The `ai_communication_logs` database table records research communication with OpenAI, Gemini, Munito and Tavily. Recording starts after the server update; previous request bodies and responses cannot be reconstructed. Existing research checkpoints remain usable.

Each event includes the project, research run, task, provider, model, timestamp and sequence number. HTTP attempts also have a call ID and reservation ID. Use **Call timeline** to inspect the request, response, usage, validation and failure events for one attempt. Automatic HTTP retries receive separate call IDs. Task events show when work starts, completes, fails or reuses a saved checkpoint.

The event details show the request payload or received response, HTTP status, elapsed time, token usage and diagnostic metadata. Unknown token usage is shown as unknown rather than zero. Filters support project, provider, event, run, call and task; pagination reads older stored events. Refreshing or opening details never starts an AI request.

Authentication and project ownership apply to both the list and detail endpoints. Authorization headers are not captured. Configured credentials and sensitive credential fields are redacted before storage. Stored payloads are limited to 256 KiB per event and marked when shortened. Oversized or interrupted transport bodies are represented by an omission record rather than an unsafe partial body. Prompts, source excerpts and model output otherwise remain visible to the workspace owner.

If the request-start event cannot be saved, the external request is not sent. If later logging fails after a valid answer, usage is accounted for and the completed model answer or successful search is checkpointed before research pauses. Resuming reuses that checkpoint. Invalid model answers retain their error and validation events.

The table is created automatically when the Node server opens an existing database. The additive portable migration is `0004_ai_communication_logs`. Updates retain existing projects, PDFs, checkpoints and credentials. Deleting a project removes its communication history with the project's other data. No automatic log retention cleanup is enabled.

Read-only APIs:

```text
GET /api/ai-logs?businessId=PROJECT&provider=gemini&limit=50
GET /api/ai-logs?callId=CALL_ID
GET /api/ai-logs/LOG_ID
```

List responses omit large payloads; the event detail endpoint returns the stored, redacted payload. Both endpoints use the current authenticated owner and ignore caller-supplied owner identity.
