# Annual offer conversion tracking

After a successful paid pilot and guarantee closure, the existing annual-offer action creates a separate Sales quotation for one of the three frozen annual tiers. The operating-model page now follows that actual quotation through draft, buyer decision and recorded receipts. It does not stop at the original draft-created marker.

## Owner workflow

Open the pilot's **Annual conversion** card to see the original quote reference, chosen tier, current quote amount, recorded annual receipts and remaining balance against an accepted quotation. **Open original annual offer** and **Review annual receipts** open the exact quotation in its original Sales workspace. Sales highlights that quote and filters its receipts; **Show all quotations and receipts** clears the selection. Pilot receipts remain separate.

Record the buyer's decision and money already received through the existing Sales workflow. A partial receipt reduces the remaining balance. Full recorded payment changes the card to **Annual payment recorded**. Voiding an erroneous receipt retains its history, excludes its amount and restores the balance. An excess legacy receipt is flagged for review, with a zero remaining balance and a separate excess amount; no refund is executed.

The overview totals linked annual offers once per quote: accepted quote value, recorded annual receipts and remaining accepted balances. These owner-recorded figures do not establish bank verification, active subscriptions, service activation, renewal revenue or ARR. A quotation's expiry date is not a payment due date.

## My work and historical records

An accepted annual quote with a remaining balance produces an unscheduled **Annual payment review** item in My work. It links to the exact quote and original receipts view. The task disappears when the balance is fully recorded and returns after a receipt correction. It is derived from existing records rather than maintained as a second task ledger.

Superseding upstream Marketing/Sales inputs retains the historical quotation and outstanding review item. Historical Sales workspaces keep their existing read-only protections; this feature does not reopen them for editing. Archived projects disappear from active My work while their history remains readable. Company/project scope applies to every join, task and download. A missing, foreign or mismatched quote link displays an unavailable notice without exposing its reference or amounts.

The card compares the actual quote amount with the chosen frozen tier price and flags a difference. Matching amounts do not verify unchanged scope or limits; review the actual agreement. Frozen pilot terms and tier descriptions are not rewritten when the Sales quote changes.

## Dossiers, PDF and consistency

The pilot dossier and PDF progress report now include the actual annual quote status, recorded annual receipt total and accepted balance. The internal JSON also includes the scoped annual-offer projection. Voided receipts are excluded; historical records and changed prices receive explicit notices. The PDF retains its privacy projection and does not add bank references or partner identities. Free-text evidence still requires review before sharing.

Dossier pagination and downloads from the new UI bind both the displayed FORGE revision and annual Sales workspace revision. A changed quotation or receipt requires a reload rather than silently substituting new financial values into an older displayed dossier. The server also rechecks revisions during assembly. Existing clients without the additional Sales token remain compatible.

## Delivery and verification

No migration, new dependency, credential, AI request or payment processor is required. Data is read from the existing scoped Sales quotation, opportunity and receipt tables. Docker, asset packaging and the public-demo static allowlist include the new frontend asset without granting anonymous access to company data. Deploy through the normal Hetzner update procedure.

Full regression: **777 passed, 0 failed, 0 skipped**; the standalone portfolio/migration suite also passed. After the final background-refresh correction, all 11 focused Sales UI, Docker asset and public-demo checks passed; clearing the selected quotation stays effective after polling. Coverage includes partial/full receipts, voids, rejection/cancellation, historical workspaces, duplicate links, archives, foreign-company records, price drift, excess legacy receipts, concurrent dossier reads, revision-bound downloads, exact quote navigation and escaped UI content.

An isolated browser test used synthetic records and no external providers. It verified the annual quote link, receipt filtering, a partial EUR 1,000 receipt against EUR 3,600, and recording the remaining EUR 2,600 to produce a zero annual balance. The EUR 1,000.01 pilot receipt stayed separate. No browser errors were recorded. The generated eight-page PDF was checked for annual values and its final two pages were visually inspected. These checks do not establish a real customer outcome or a live Hetzner rollout.
