# Websites and social marketing

Stage 3 on the Node/Hetzner edition turns selected **real GTM strategies** into candidate websites and organic social campaigns. It uses the existing OpenAI, Gemini or Munito configuration and the project's selected review agents. Existing simulated stages retain their original simulation labels. The static GitHub edition and hosted simulation Worker do not publish websites or social posts.

## Generate and review

After preparation, the Marketing workspace has six sections: **Overview**, **Website & domain**, **Social campaigns**, **Enquiries**, **Results** and **Connections**. Overview shows recorded requests, enquiries, enquiry/request rate and confirmed publications, plus the next steps for the selected candidate. Use Results to compare every candidate and see which ones still need a recorded experiment. Social connections are optional for a website-only test.

After real Go-To-Market finishes, open **Marketing → Prepare websites and campaigns**. For each surviving candidate the model prepares:

- Landing-page copy, metadata, benefits, process, FAQ, the saved GTM catalogue/prices and a working enquiry form.
- A 30-day content calendar with three posts each for LinkedIn, Facebook, Instagram, X, TikTok and YouTube.
- Image/media briefs, and production scripts for TikTok and YouTube videos.
- Independent readiness assessments from the selected project agents. Select the score to inspect their saved assessments and citations.

This preparation is durable and resumable. Failed AI work retries every 20 minutes; manual pause disables retry. The saved preparation reaches 100%, then waits for publishing and measurement. It does not mark the marketing experiment finished or unlock Sales yet. AI requests and validation failures appear in **AI logs**.

Review the private website preview, catalogue and copy. **Download HTML draft** exports the preview, with its form disabled. **Publish website** exposes that candidate at `/sites/<random-token>/` on the same server and enables its enquiry form. **Unpublish website** removes anonymous access and stops new local social dispatch. The workspace, previews, API, plans and lead list remain authenticated. Published sites contain no generated JavaScript, payment flow or advertising cookies.

**Website & domain → Edit website copy** edits brand, headline, supporting message, CTA, about copy, SEO fields, benefits, process steps and FAQ. Saving is local to the server and makes no AI call; the canonical GTM catalogue/prices and social drafts remain unchanged. Unpublish the generated website and pause its campaign before editing. Finalized experiments retain their tested website; preparing Marketing again starts new editable assets. Server validation, campaign revisions and ownership protect saves, and `website_draft_updated` records the edit. The workspace labels owner-edited copy so original AI readiness reviews are not presented as reviews of the changes.

The server records page requests and consented enquiry submissions. Requests include bots and repeated loads; they are not unique visitors or verified customers. Enquiries are stored for the business owner and are not automatically emailed. **View saved enquiries** displays up to 200 recent submissions. Forms include a honeypot and a basic submission rate limit.

In **Enquiries**, load the latest 200 submissions and use **Download enquiries CSV** for a private export of name, email, message, source and timestamp. In **Social campaigns**, filter saved posts by network/status and use **Download calendar CSV** to export all saved copy, media briefs, video scripts and scheduling/delivery fields. Downloads do not send messages or invoke AI. Spreadsheet formula prefixes are neutralized, and Unicode/newlines remain readable. Account selections, start time, active section and network/status filters survive a manual workspace refresh; approval must still be explicitly checked before enabling a campaign.

## Connect the six networks

Publishing uses the [Postiz public API](https://docs.postiz.com/public-api/introduction). Connect your social accounts in Postiz, then paste your **Postiz API key** into the project's **Connect Postiz** field. The application verifies the key by loading connected accounts. Each project stores its key encrypted; keys are never returned to the browser, written to AI prompts or included in project/AI log exports. Use **Refresh connected accounts** after linking or renewing a social account.

The default endpoint is `https://api.postiz.com/public/v1`, with the account dashboard at `https://platform.postiz.com`. Postiz cloud service charges, network permissions and account requirements are managed in your Postiz account. This integration does not buy a plan, credits or ads.

To use an existing self-hosted Postiz instance, add operator-controlled endpoints to `/etc/businessengine/ai.env`, then run the normal updater:

```dotenv
POSTIZ_BASE_URL='https://your-postiz.example/api/public/v1'
POSTIZ_DASHBOARD_URL='https://your-postiz.example'
```

Use the exact public API base URL of your installation; deployments can have different reverse-proxy prefixes. See the [Postiz self-hosting documentation](https://docs.postiz.com/installation/docker-compose). The AI configuration helper preserves these two settings. Endpoint changes require reconnecting/reviewing the project's destination accounts before enabling campaigns.

The server creates a persistent credential encryption key next to the database, e.g. `/data/business-engine.sqlite.marketing.key`, with mode `0600`. **Back up this file together with the database.** The Hetzner updater's data-volume backup includes it. Restoring a database without this key requires reconnecting the affected Postiz accounts. The key file is excluded from Git.

## Media and activation

Open each calendar item to review its copy and media brief. **Edit copy and media** supports one public HTTPS image or video URL and an AI-generated-media disclosure. Use publicly retrievable CDN/file URLs, not a private page or local-network address. Credentials must not appear in media URLs.

LinkedIn, Facebook and X support the text-only flow. Instagram needs an image or video. TikTok and YouTube require a prepared video file. The module supplies video scripts, titles and descriptions. You can now generate a video through Postiz using the controls below, or attach your prepared video URL before enabling those posts. Items with missing required media remain drafts.

Choose each destination account, a future campaign start time and the campaign approval checkbox, then select **Enable scheduled publishing**. Nothing posts before this explicit activation. The server dispatches due posts while the browser is closed, at most one per minute per process. A second worker must acquire the same durable post claim, so it cannot submit the same item twice. Days come from the saved calendar, with staggered network time slots.

YouTube defaults to public visibility and not made for kids. TikTok defaults to direct public posting, own-brand disclosure, comments enabled, duet/stitch disabled, and no added music. The media disclosure is propagated to supported networks. Review these defaults and network-specific permissions before approving a campaign; unsupported media or account settings cause a visible delivery error.

Postiz acceptance is shown as **submitted**, not **published**. Delivery status is checked periodically (at most once per 20 minutes for a pending campaign) and through **Check delivery in Postiz**. Only a confirmed `PUBLISHED` provider status counts as a published post. An explicitly rejected rate-limited request can retry after 20 minutes, with bounded attempts. A timeout, lost worker or ambiguous post receipt becomes **uncertain** and is never automatically reposted. Reconcile it in Postiz first.

**Pause campaign** stops new local dispatch. A post already accepted by Postiz may still publish. Editing copy or media requires pausing first; submitted/uncertain items cannot be edited or automatically resent. Every dispatch and delivery transition is saved in `marketing_events` with bounded metadata, without provider response bodies or credentials.

## Finish the experiment

Each candidate needs a recorded page request or a confirmed social publication before finalization. Review the measurements, then choose **Finalize marketing with current measurements**.

The final ranking is **40% saved agent readiness + 60% measured performance**. Performance equally combines relative enquiry volume and enquiry-to-request conversion across candidates, with a zero performance component when there are no enquiries. This does not infer social reach, newsletter subscribers, email replies, payments or revenue. The UI labels the recorded metrics explicitly.

Finalization stops future local scheduled dispatch, retains half the candidates rounded up with a minimum of one, and unlocks Sales. The Node edition opens an owner-recorded Sales workspace for the selected candidates; see [Sales workflow](SALES.md). Saved Sales history stays available after upstream resets. **Prepare Marketing again** resets Marketing/Sales and unpublishes obsolete sites while preserving PMF/GTM. Resetting project parameters or an earlier stage immediately invalidates old public sites and scheduled dispatch. Deleting a project cascades its campaigns, posts, credentials, leads and events.

## Update and verify

```bash
sudo bash /opt/businessengine/deploy/hetzner.sh
```

The schema upgrade adds campaign, post, connection, traffic, lead and event tables without replacing existing PMF/GTM work. Docker includes the new UI assets. No package installation is required for the application connector. Successful tests use mocked AI and Postiz responses; real provider permissions, credentials and media must be checked with your own connected accounts before launching a real campaign.

`BUSINESS_ENGINE_MARKETING_MODE=simulation` keeps stage 3 simulated for development. An already started real marketing run cannot silently resume as a simulation. Restoring the original provider/model settings or explicitly starting a new preparation is required.


## Review public enquiries

Submitted email addresses are unverified. Open **Customer enquiries → View saved enquiries** and use **Count as qualified** or **Reject** after reviewing each contact. Qualification is an owner judgement, not email verification. Only distinct qualified addresses contribute to the 60% performance component; visits and raw submissions cannot raise or lower the ranking. Existing saved stage selections are not recalculated when later contacts are reviewed.

Qualification also permits automatic Sales import and AI draft preparation for selected candidates. Sending is a separate approval of the exact recipient and all four messages in Sales. Raw submissions cannot automatically generate drafts or send email. See [Public form protection](PUBLIC-FORMS.md).


## Generate and approve images and videos

In **Marketing → Social campaigns**, expand a draft post and choose **Generate image** or **Generate video**. Image generation is offered on image-compatible networks; TikTok and YouTube offer video because they require a video attachment. Pause the campaign before requesting or approving media. Review/edit the proposed creative brief and explicitly accept that the request may use your Postiz plan credits. Video uses the Postiz `veo3` generator with vertical or horizontal orientation; its availability, length, model output and resolution depend on Postiz. A production script is creative direction, not a guarantee that one generated clip covers a whole campaign script. This integration does not purchase credits, upgrade a plan or generate media automatically during PMF/GTM/Marketing preparation.

Generation uses the project's existing encrypted Postiz key. Images use the documented MCP `generateImageTool` at `https://mcp.postiz.com/mcp`, with the key in a Bearer header (never a URL). Videos use the documented REST `POST /generate-video`. No additional OpenAI or Gemini key is required for these Postiz operations. Postiz plan/credit restrictions still apply. The image tool is discovered before calling it; an unavailable tool or exhausted quota is shown as an error, without an alternative paid-provider fallback.

Requests are stored in `marketing_media_jobs` and processed by the Node server, with at most two concurrent jobs per worker. Closing the browser does not discard a job. Repeated submission of the same request identifier does not generate another version. Each explicit new generation gets a new version and can consume another Postiz credit. The UI refreshes local job state while work is pending; reads never start generation. The latest ten versions are shown, and older versions remain in the database. Media binaries remain in the Postiz library; BusinessEngine saves their returned IDs, public URLs, prompt, status and approval record.

Completed results appear as **Awaiting media approval**, with an image/video preview. Choose **Review and approve media**, inspect both the media and accompanying post, then explicitly check the review box and choose **Approve media for this post**. This attaches that exact result and marks it as AI-generated. It does not publish or schedule anything. Campaign-level publishing approval remains a separate step. Posts awaiting generation, failed/uncertain results or review are skipped when scheduling. Dispatch rechecks media approval against the current post and attachment before contacting the publishing provider. Edits invalidate an existing generated-media approval; the same asset can be reviewed again without generating it again. An unchanged save preserves approval.

**Discard this version** stops local work or rejects the result; it does not request a refund or delete the Postiz library file. Discarding an attached approved version removes that attachment. Discarding a replacement leaves an earlier approved attachment in place. Unknown network outcomes and expired worker leases become **uncertain**, never automatically reissued: check the Postiz library before requesting another version. A new request is always explicit. Provider-error bodies and keys are not included in public errors or campaign events. Archive cancels queued/running local jobs; restore does not restart them. Reset/deletion fences late results. All verification uses provider mocks, not live generation or paid credits.

For a self-hosted Postiz instance, the default MCP address is its REST endpoint's origin plus `/mcp`. If your proxy uses a different path, set the operator-controlled `POSTIZ_MCP_URL` alongside `POSTIZ_BASE_URL` in `/etc/businessengine/ai.env`, then redeploy. The AI configuration helper preserves this value. Changing the connector/credentials invalidates queued generation; reconnect and request a new version. Self-hosted Postiz must itself have its image/video provider keys configured.

API references: [image generation tool](https://docs.postiz.com/mcp/tools), [MCP header authentication](https://docs.postiz.com/mcp/setup), [video generation](https://docs.postiz.com/public-api/video/generate).
