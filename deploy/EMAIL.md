# Automatic Sales email through Resend

The Node/Hetzner edition sends saved Sales offers and follow-up messages through **Resend**, separately from AI draft preparation. Every project starts with email delivery paused. Configure the server and explicitly enable the project. No real emails are sent by the automated test suite.

## Configure Resend

1. Create a Resend API key with sending access. Add and verify the domain used by your sender address in the [Resend domain dashboard](https://resend.com/docs/add-a-domain).
2. Enable **Receiving** on a subdomain such as `reply.example.com`, and copy its MX record from Resend into your DNS. Use a receiving subdomain so existing business mailbox MX records remain intact. See [custom receiving domains](https://resend.com/docs/dashboard/receiving/custom-domains).
3. Add a webhook pointing to `https://YOUR-BUSINESSENGINE-HOST/sales-email/webhook`. Select `email.sent`, `email.delivered`, `email.bounced`, `email.complained`, `email.suppressed`, `email.failed`, and `email.received`. Copy its signing secret. The application verifies the raw body, timestamp and Svix signature before recording or applying events. See [Resend webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests).

The reply domain receives unique `be-…@reply.example.com` addresses for each sequence. Incoming reply events stop that recipient's sequences in this project. Read incoming message content in the Resend dashboard; the app records that a reply arrived and stops follow-ups, without forwarding or auto-answering the incoming email.

## Set server values

On Hetzner edit the existing private configuration file:

```bash
sudoedit /etc/businessengine/ai.env
```

Keep existing AI settings and add:

```dotenv
RESEND_API_KEY=re_YOUR_PRIVATE_KEY
SALES_EMAIL_FROM=sales@example.com
SALES_EMAIL_REPLY_DOMAIN=reply.example.com
RESEND_WEBHOOK_SECRET=whsec_YOUR_SIGNING_SECRET
```

Do not put these secrets in Git, browser forms or chat. The existing Docker service reads this root-managed file. `PUBLIC_ORIGIN` is supplied by the deployment configuration and must be the public HTTPS address of this app. Use the existing deployment domain or trusted HTTPS IP setup; private localhost mode cannot receive Resend callbacks. Sender and receiving domain verification must be completed in Resend. Configuration readiness checks validate local settings; actual provider rejection is shown in the delivery log.

Update/restart:

```bash
sudo bash /opt/businessengine/deploy/hetzner.sh
```

Check **Sales → Email delivery**. Its sender, reply domain and webhook URL must match Resend. Configure the signature, daily attempt limit and initial delay, then enable delivery. Enabling the project does **not** approve any recipient or start sending.

Choose **Review [contact]**, inspect the recipient, priced proposal and all four messages, check the approval box and select **Approve and schedule**. Approval is bound to that recipient, sender, saved inputs and immutable message payloads. Changed content requires a fresh review; a stale approval request is rejected. After approval, the saved initial delay and automatic follow-up schedule apply.

After this security update, existing sequences without an individual approval are held, including remaining follow-ups. Review and approve them to continue. Their payloads, send receipts, attempt counters and deduplication windows are preserved. No confirmation email is automatically sent to an unverified submitted address. This is owner approval, not proof of email ownership.


## Delivery behavior

- A sequence uses the latest ready Sales reply and three follow-up drafts. All four must still have draft status and a valid recipient. Every contact, including an imported Marketing enquiry, requires an individually reviewed and approved sequence.
- Initial offers include the saved quotation as an HTML table, a matching plain-text version and a `.txt` proposal attachment. Prices and quantities are frozen from saved quotations, not invented during sending. If no priced quotation exists, the prepared discovery reply can be sent without a price claim.
- Follow-ups run on days 3, 7 and 14 after the initial email is accepted by Resend. Each waits for the previous email to be accepted; after downtime, there is at least one day between subsequent sends. Provider acceptance is separate from a verified delivery event. Neither implies a sale, quote acceptance or payment.
- The durable queue is processed with the browser closed. A workspace revision check fences queue creation, and each outbox item has an atomic lease and a stable provider idempotency key. Two workers cannot dispatch the same lease. Payloads are immutable once queued; previews show the exact frozen recipient, text, signature and priced proposal.
- Known rate-limit failures can retry. Network/timeout/server errors are uncertain and retry only with the identical payload and key, within a conservative 23-hour window from the first attempt. Resend documents a [24-hour idempotency window](https://resend.com/docs/dashboard/emails/idempotency-keys). Outside our window, unknown delivery requires provider-log review and will not automatically resend. Rotating the sender/key or changing source content stops affected sequences for review.
- Email replies, recipient opt-outs, bounces, complaints, closed opportunities and upstream resets stop remaining sends. Quote/message/contact edits also stop outdated sequences. Signed webhook events may arrive before the API response; provider tags reconcile them with the durable outbox. Duplicate webhook IDs are applied once.
- Recipients can stop related follow-ups through the email footer. GET displays a confirmation form; POST applies the stop, including one-click unsubscribe clients. Bounced, complaining and opted-out addresses are suppressed for this project. A delivered event cannot reverse a bounce or complaint.
- **Pause sending** preserves pending messages without dispatch, including a pause while the scheduler is selecting or claiming a message. A claim paused before contacting Resend is released without consuming a delivery attempt or adding a retry delay. Resuming keeps the same payload and idempotency key; earlier uncertain attempts keep their original deduplication window. **Stop sequence** cancels that recipient's remaining queue. Already accepted email cannot be recalled. An unsent stopped sequence can be replaced through **Review and approve a recipient**, with separate authorization; already-sent or uncertain initial messages are not blindly resent. Regenerating AI drafts alone never creates another initial email for an existing sequence.

The project daily limit counts delivery attempts, including retries. Resend account limits and charges still apply; no plan upgrade or balance top-up is performed. Use the delivery log for `scheduled`, `sending`, `accepted`, `delivered`, `failed`, `uncertain` and cancellation states. API error bodies and credentials are not stored or displayed. Public access is limited to the signed webhook and opaque unsubscribe routes; project data, previews and settings retain owner authentication.
