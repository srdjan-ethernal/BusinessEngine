# Sales workspace (Node / Hetzner)

Update with `sudo bash /opt/businessengine/deploy/hetzner.sh`. The existing SQLite database is upgraded automatically; back it up as described in the deployment guide. No new API key, subscription or payment connector is required for Sales CRM records. This workspace is available in the Node edition; the portable Worker and static demonstration retain simulated Sales.

## Open Sales

Complete real Marketing and its candidate selection, then open the fourth wizard stage, **Sales**. Alternatively choose **Start from Step: 5 — Sales**, upload a business plan and GTM document, and supply the public HTTPS website. Click **Start Sales workspace**. Earlier stages are kept. A previous simulated Sales output is retained in the new workspace's JSON export; it is not converted into actual orders or receipts.

The workspace has seven sections:

- **Overview**: separate open pipeline estimates, accepted quotation value, recorded receipts, won deals, follow-ups and candidate outcomes.
- **Pipeline**: import enquiries from the current Marketing run's selected candidates, or add contacts manually. Repeated imports do not duplicate enquiries in the same workspace. Edit qualification, expected value, follow-up date, expected close date, notes and lost reason.
- **Quotations**: prepare up to 50 line items in EUR. Review the catalogue's suggested item and price when present. Download printable HTML and use your browser's **Print → Save as PDF**. Use **Edit** to revise a draft before accepting it. Accepted, rejected and cancelled quotations are immutable. Record acceptance, rejection or cancellation explicitly. Only one quotation can be accepted per opportunity; acceptance marks it won. A rejected quote does not automatically mark the entire opportunity lost.
- **AI drafts**: generation status, model, usage, proposed scope, missing information and saved versions for each contact.
- **Follow-ups**: the latest ready initial reply and three follow-ups per contact, with edit, copy, plain-text download and owner-recorded handled/dismissed status.
- **Receipts**: record money already received against accepted quotations, with its date and unique project reference. Partial receipts are supported. Overpayment and repeated active references are rejected. Incorrect entries can be voided with a reason; the original is retained.
- **Activity**: latest 200 saved Sales actions. **Export Sales log** downloads all workspace contacts, quotations, receipts and activity as owner-private JSON.

AI prepares commercial drafts; buyer acceptance and money received remain owner-recorded. There is no email sending, payment collection, processor verification, tax calculation or automatic sales scoring. Accepted value is separate from received money; neither is profit. Use **Open Sales pitch requests** for the existing on-demand AI pitch generation workflow. Requesting a pitch uses the configured provider. Opening an existing paused CRM only reads saved records; enabled background Sales automation can use the provider while the browser is closed.

## Finish and continue

Record at least one won or lost outcome for every candidate. A lost opportunity requires a reason; winning requires an accepted quotation. Click **Finalize Sales validation**, then confirm the displayed snapshot action. All Sales candidates remain in the saved result. Validation can complete with lost outcomes and zero receipts; it makes no claim of proven product demand. A completed snapshot is immutable, while the current pipeline remains usable for daily operations. Project results show the saved snapshot; the Sales workspace shows current records.

**My business** and business details show recorded receipts and won deals once a Sales workspace exists. Project totals include non-voided receipts across all its histories. Sample revenue/profit does not enter those totals; profit is not recorded. When the portfolio contains Sales records, the top financial cards report only owner-entered receipts and won deals, excluding sample projects.

Changing upstream inputs invalidates the previous Sales workspace for writing. Its records and exports remain available through **Sales workspace → Workspace history** on the business detail page. Once the new Marketing or supplied inputs are complete, open Sales for the current inputs. Historical enquiries are not silently moved or copied; importing a later run may represent the same customer again, so review them. Receipt references remain unique across project histories. Deleting the project deletes all of its Sales workspaces and records.

Changes use workspace revision checks to reject stale or concurrent writes. Access is restricted to the authenticated project owner and application origin. Credentials and message delivery are handled by existing deployment integrations; Sales introduces no new external communication.

## Automatic AI proposal and follow-up preparation

New Sales workspaces enable **AI Sales assistant** automatically. Existing workspaces stay paused until the owner clicks **Enable automation**. Use **Pause automation** to stop automatic import and pending automatic AI work. Enable it again to resume eligible cancelled work and process new enquiries. This does not send any email. Manual **AI drafts** / **Generate new version** requests remain available while automatic processing is paused.

The server imports enquiries only from the current Marketing run and candidates selected for Sales. Each enquiry is imported once per workspace. When no quotation or earlier AI preparation exists, it queues one durable preparation job. A configured OpenAI, Gemini or Munito client is required for generation; without it, enquiries can be imported and the UI displays the setup requirement. The provider, planning model and token allowance use the existing server AI configuration. Generation consumes its API allowance. No additional search API is used.

For each contact, the model receives the contact name, company, enquiry and saved commercial offer context. The dedicated recipient email field is excluded from the model request; customer text may itself contain identifying information. No other projects, founder private notes or entire business document portfolio are sent. The response proposes offer IDs and quantities. The server resolves their prices strictly from the saved catalogue, or reuses an existing draft quotation for that contact. Unknown offers, repeated offer IDs and monetary claims in generated prose are rejected. Missing offers or prices yield discovery questions and message drafts without an invented priced quotation.

Successful preparation saves a draft quotation when pricing is available, plus an initial reply and follow-ups for days **3, 7 and 14** relative to when the owner sends the initial reply. These are suggested offsets, not scheduled delivery. Nothing is sent automatically and no sale is marked won by generation. Review scope and quantities, edit the quotation and messages, then copy or download them for your chosen sending channel. **Handled** records the owner's action; it is not a delivery receipt. Asking for a new version retains earlier AI responses and edited messages, and reuses an existing draft quotation without overwriting its commercial terms. **Prepare missing AI drafts** handles open opportunities that have no previous AI job, including manually entered contacts.

Jobs, versions, reservations and usage survive navigation and restarts. Known transient provider errors and quota failures can retry after **20 minutes**, within three provider requests and the configured token allowance per version. Completed output is reused, not regenerated by polling. An interrupted call with an unknown billing outcome or exhausted allowance requires review and a new version. Changed enquiry text, contact details, catalogue or quotations invalidate pending output before it is saved; upstream resets invalidate the whole workspace. Input changes detected before a provider request prevent that request. Two workers cannot claim the same job. Automatic failures never accept a quote or fabricate receipts.

**AI logs** and **Export logs** include Sales requests under stage 4 with operation `sales_draft`, prompt/response events, model and usage, using the existing credential redaction and owner isolation. Sales JSON export includes all draft versions and edited follow-up records. Project deletion cascades AI jobs, messages, reservations and their communication logs.
