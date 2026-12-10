# Sales workspace (Node / Hetzner)

Update with `sudo bash /opt/businessengine/deploy/hetzner.sh`. The existing SQLite database is upgraded automatically; back it up as described in the deployment guide. No new API key, subscription or payment connector is required for Sales CRM records. This workspace is available in the Node edition; the portable Worker and static demonstration retain simulated Sales.

## Open Sales

Complete real Marketing and its candidate selection, then open the fourth wizard stage, **Sales**. Alternatively choose **Start from Step: 5 — Sales**, upload a business plan and GTM document, and supply the public HTTPS website. Click **Start Sales workspace**. Earlier stages are kept. A previous simulated Sales output is retained in the new workspace's JSON export; it is not converted into actual orders or receipts.

The workspace has five sections:

- **Overview**: separate open pipeline estimates, accepted quotation value, recorded receipts, won deals, follow-ups and candidate outcomes.
- **Pipeline**: import enquiries from the current Marketing run's selected candidates, or add contacts manually. Repeated imports do not duplicate enquiries in the same workspace. Edit qualification, expected value, follow-up date, expected close date, notes and lost reason.
- **Quotations**: prepare up to 50 line items in EUR. Review the catalogue's suggested item and price when present. Download printable HTML and use your browser's **Print → Save as PDF**. To revise a draft, cancel it and prepare a replacement. Record acceptance, rejection or cancellation explicitly. Only one quotation can be accepted per opportunity; acceptance marks it won. A rejected quote does not automatically mark the entire opportunity lost.
- **Receipts**: record money already received against accepted quotations, with its date and unique project reference. Partial receipts are supported. Overpayment and repeated active references are rejected. Incorrect entries can be voided with a reason; the original is retained.
- **Activity**: latest 200 saved Sales actions. **Export Sales log** downloads all workspace contacts, quotations, receipts and activity as owner-private JSON.

There is no email sending, payment collection, processor verification, tax calculation or automatic sales scoring. Accepted value is separate from received money; neither is profit. Use **Open Sales pitch requests** for the existing on-demand AI pitch generation workflow. Requesting a pitch uses the configured provider; opening the CRM does not.

## Finish and continue

Record at least one won or lost outcome for every candidate. A lost opportunity requires a reason; winning requires an accepted quotation. Click **Finalize Sales validation**, then confirm the displayed snapshot action. All Sales candidates remain in the saved result. Validation can complete with lost outcomes and zero receipts; it makes no claim of proven product demand. A completed snapshot is immutable, while the current pipeline remains usable for daily operations. Project results show the saved snapshot; the Sales workspace shows current records.

**My business** and business details show recorded receipts and won deals once a Sales workspace exists. Project totals include non-voided receipts across all its histories. Sample revenue/profit does not enter those totals; profit is not recorded. When the portfolio contains Sales records, the top financial cards report only owner-entered receipts and won deals, excluding sample projects.

Changing upstream inputs invalidates the previous Sales workspace for writing. Its records and exports remain available through **Sales workspace → Workspace history** on the business detail page. Once the new Marketing or supplied inputs are complete, open Sales for the current inputs. Historical enquiries are not silently moved or copied; importing a later run may represent the same customer again, so review them. Receipt references remain unique across project histories. Deleting the project deletes all of its Sales workspaces and records.

Changes use workspace revision checks to reject stale or concurrent writes. Access is restricted to the authenticated project owner and application origin. Credentials and message delivery are handled by existing deployment integrations; Sales introduces no new external communication.
