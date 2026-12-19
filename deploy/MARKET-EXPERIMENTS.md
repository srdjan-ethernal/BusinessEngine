# Market experiments and customer discovery

Open a saved project, then **Market experiments** in the sidebar or business overview. This is available before Marketing and Sales. Save a business thesis in **Thesis and evidence** first. The public demo explains that company experiments require sign-in; it never reads company data.

## Plan a test before measuring it

Create a test with a hypothesis, audience, offer, selected channels, planned EUR budget, deadline, optional saved candidate, responsible company member, and one to six measurable success criteria. Link exact claim versions and existing shared evidence. The optional **Robot factory pilot template** provides an editable founder hypothesis and seven interview questions, with no fabricated customer observations. Ethernal teams can be invited to participate through the team's normal process; the application does not contact them automatically.

Channels describe this experiment's plan. They do not reconfigure Marketing generation, enable ads, change AI spending limits or authorize publishing/sending. The experiment budget is planned expenditure, not measured provider charges or recorded campaign spend.

The lifecycle is **Draft → Active ↔ Paused → Completed**, with explicit cancellation and reasons. Starting captures the tested thesis, claim versions, evidence, criteria and start timestamp. The core plan becomes immutable; responsibility and notes can be versioned. **Copy as new draft** starts a separate hypothesis or threshold. Pausing retains the original measurement window and does not pause existing campaigns or senders. Cancelling and completing close the record to further changes. Archived projects remain readable and reject mutations.

## Customer interviews

Use **Plan / record interview**, or **Plan interview** in a CRM contact's details. Select a test after arriving from CRM. A linked contact must be active, visible and in the same project. Interviews inherit its shared/private ownership; notes without a contact are private to the recording user. A private interview cannot be assigned to another user. Opted-out contacts cannot receive a newly scheduled interview through this workflow. No scheduling service or outreach sender is invoked.

Record the participant role, interview format, planned/actual dates, questions and answers, summary, opposing observations, limitations, interpretation, next commitment and next action/date. Completed records require a past/current actual date, substantive summary and limitations. Corrections append versions. A reported payment or proposal request is a conversation observation, not a Sales receipt or accepted quotation.

**Review shared summary** opens an empty form. Write and approve a separate summary, its limitations and interpretation. Raw notes are never prefilled. Known private contact identifiers are rejected when present, but this is not a guarantee of anonymization: the user must review the text. Publication creates shared, owner-recorded experiment evidence. Its shared provenance contains the experiment, not the private contact/interview ID. The private source mapping stays in the interview publication table. Each interview version can publish once; a subsequently published correction becomes the current shared summary while previous evidence/history is retained.

All interview notes require an explicit summary publication before entering team metrics, including interviews linked to shared contacts. This avoids treating raw drafts as approved research. Missing shared summaries are **No measured data**, not zero interviews. Shared interviews use actual interview dates at calendar-day precision; they do not establish independently verified customer demand. Only the latest published summary per interview counts, preventing duplicate counting of its corrections. Other users' private notes, counts and identities do not appear in shared results, decisions or exports. A user's dedicated experiment export includes the raw interview versions currently visible to that user and must be handled as private material.

## Attribute Marketing and Sales sources

Explicitly link a current campaign, individual enquiry or Sales opportunity from this project. A candidate-specific test only accepts its own candidate's sources. The source picker lists current campaign sources and up to 1,000 recent enquiries/opportunities. Each test retains at most 100 source links. Campaign links include its enquiries; individual enquiry links do not add duplicates. A source can be excluded with a retained reason rather than deleted. Re-inclusion is intentionally not supported; use a new test when changing the attribution design.

Results distinguish:

- **Qualified enquiries:** distinct normalized email addresses from attributed Marketing records, qualified by the team. Enquiries created before the start remain baseline.
- **Quotation drafts:** non-cancelled Sales quotes created within the window. These are not sent offers or revenue.
- **Accepted quotations:** owner-recorded accepted status with an acceptance timestamp inside the window.
- **Provider-accepted offers:** first-offer messages accepted by the email provider for a quotation. This is neither proof of delivery nor customer acceptance.
- **Won deals:** current won opportunities whose earliest recorded won milestone is inside the window. Editing an old won opportunity's notes cannot make it a new win.
- **Received EUR cents:** non-void, owner-recorded receipts entered within the window, with receipt dates within it. Estimates, quoted amounts, reported interview payments and revoked receipts are excluded.
- **Manual observations:** the latest recorded cumulative integer inside the window, with date, method/limitations and optional shared evidence. Cumulative entries are not summed.

The baseline panel separately shows earlier qualified enquiries, quotations and receipts. Unknown source data is distinct from measured zero. An unavailable linked source makes its affected metric unknown, instead of implying zero or retaining a partial total. Changed campaign content/catalogue, a changed business thesis and obsolete Sales inputs create review gaps. The deadline is a planned review date, not an automatic cutoff: measurements continue until conclusion. An overdue test is flagged and requires acknowledgement; the app does not claim to reconstruct its state at the deadline. Existing external websites are not continuously monitored by this feature. Attribution records an owner's grouping; it does not establish causation, conversion lift or independently audited revenue.

## Conclude with a recorded decision

Review the results and select **Continue**, **Pivot**, **Stop**, or **Gather more evidence**, with reasoning, risks, responsible member, next action and review date. Missing/changed data requires explicit acknowledgement. Targets never automatically select the business decision or advance project stages.

The conclusion atomically saves the frozen aggregate result, an experiment evidence record, a standard decision with the exact captured thesis/claim references, and a completed experiment version. A stale knowledge revision, new commercial data during review, or validation failure leaves no partial conclusion or decision. Once saved, later receipt changes or enquiry qualifications cannot rewrite that historical result. Follow the decision link to its normal versioned history and download.

**Download visible history** exports the test versions, result and the latest interview notes currently visible to the user. Each interview’s **Read / history → Download interview history** exports all retained versions of that interview. Team results and conclusions contain no raw notes. Closed tests are historical; copy one into a new draft for another measurement window.

## Daily work and operations

My work includes active/paused experiment deadlines, planned interviews and completed-interview next actions. **Mine and unassigned** respects accountability; team view still hides private notes. Opted-out/archived CRM contacts and archived parent accounts stop surfacing as actionable interviews. Closed tests stop surfacing their work. Links open the exact experiment or interview history.

Deployment uses the existing Hetzner updater and SQLite backup/rollback path. No dependency or provider key is added. `0027_market_experiments.sql` adds eight tables: experiments, plan versions, source links, interviews, interview versions, publications, observations and conclusions. They are included in backup structure inspection. Mutations share the existing knowledge CAS/idempotency transaction. Conclusions additionally compare a scoped commercial dependency token in that transaction. SaaS company/user identity comes from the authenticated server context. There are no new public data endpoints, senders or automatic jobs.

Retention bounds: 100 tests per project, 100 plan versions per test, 300 interviews per test, 100 versions per interview, 500 observations per test, 100 linked sources per test. Captured business context is capped at 100 KB. Shared evidence and decisions continue using their existing project capacities. Read-only records are preserved when capacity is reached.

Actual interviews, customer commitments and pilot outcomes must be recorded by the team. Templates, automated fixtures and AI assessments are not real customer validation.
