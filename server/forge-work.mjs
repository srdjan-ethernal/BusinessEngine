// These are projections of the commercial ledger, never a second task ledger.
// Resolving an item in Operating model removes it from the next read.
export const forgeWorkKinds=['pilot_delivery','pilot_guarantee','referral_payout','annual_offer','annual_payment','annual_onboarding','customer_success','annual_renewal','renewal_commercial'];
export function appendForgeWork({use,scope,cols,parts}){
 const data=path=>`json_extract(p.data_json,'$.${path}')`;
 const company=`COALESCE(${data('buyerCompany')},'B2B buyer')`;
 const push=(kind,title,detail,due,where,priority='2')=>{
  if(!use(kind))return;
  const scoped=scope('p');
  parts.push(`SELECT ${cols(`'${kind}:'||p.id`,'p.business_id','p.id',kind,title,detail,due,"''","''","''","''",priority)} FROM forge_pilots p WHERE ${scoped} AND ${where}`);
 };
 push('pilot_delivery',`CASE p.status WHEN 'draft' THEN 'Prepare paid-pilot offer: ' WHEN 'offered' THEN 'Review unpaid pilot offer: ' WHEN 'paid' THEN 'Record delivery start: ' ELSE 'Assess pilot criteria: ' END||${company}`,
  `CASE p.status WHEN 'draft' THEN 'Review the frozen scope and criteria before creating an offer draft.' WHEN 'offered' THEN 'Payment is not recorded. Follow up with the buyer; do not infer payment from an accepted offer.' WHEN 'paid' THEN 'Full payment is recorded. Confirm the agreed start and record actual delivery.' ELSE 'Compare every pre-agreed target with measured evidence; passing is not assumed.' END||CASE WHEN json_type(p.data_json,'$.assessmentDraft')='object' THEN ' Assessment draft saved; not finalized.' ELSE '' END`,
  `CASE p.status WHEN 'paid' THEN COALESCE(${data('startOn')},'') WHEN 'active' THEN COALESCE(${data('endsOn')},'') ELSE '' END`,
  "p.status IN ('draft','offered','paid','active')");
 push('pilot_guarantee',`CASE p.status WHEN 'claim_open' THEN 'Review guarantee claim: ' WHEN 'refund_due' THEN 'Resolve full-refund obligation: ' ELSE 'Review guarantee closure: ' END||${company}`,
  `CASE p.status WHEN 'claim_open' THEN 'Open claim requires human review. A claim is not proof of failed criteria; assessment must wait until delivery ends.' WHEN 'refund_due' THEN 'Failed agreed criteria require a full gross-pilot refund. Complete the transfer externally, then record its reference.' ELSE 'Close only after the assessment/claim deadline, with successful criteria and no unresolved claim or refund.' END||CASE WHEN json_type(p.data_json,'$.assessmentDraft')='object' THEN ' Assessment draft saved; not finalized.' ELSE '' END`,
  `CASE WHEN p.status='passed' THEN COALESCE(date(${data('assessmentDeadline')},'+1 day'),'') ELSE '' END`,
  "p.status IN ('claim_open','refund_due','passed')",`CASE WHEN p.status IN ('claim_open','refund_due') THEN 0 ELSE 2 END`);
 push('referral_payout',`'Review eligible referral payout: '||${company}`,
  "'50% of the gross pilot price is eligible. Verify the actual external transfer before recording a payout; FORGE sends no money.'","''",
  `p.status='closed' AND ${data('partner')} IS NOT NULL AND ${data('payment.amountCents')}=${data('grossCents')} AND ${data('refund')} IS NULL AND ${data('claim')} IS NULL AND ${data('commissionPayment')} IS NULL`);
 push('annual_offer',`'Prepare annual subscription offer: '||${company}`,
  "'Choose one of the three frozen annual tiers and review the offer with the buyer. A closed pilot does not activate or bill a subscription.'","''",
  `p.status='closed' AND ${data('refund')} IS NULL AND COALESCE(${data('annualQuoteId')},'')=''`);
 if(use('annual_payment')){
  const scoped=scope('p');
  parts.push(`SELECT DISTINCT ${cols("'annual_payment:'||q.id",'p.business_id','q.id','annual_payment',"'Review annual payment: '||o.company","'Accepted annual quote '||q.reference||' has an outstanding owner-recorded balance. Open its original Sales workspace; historical records may be read only. No due date or bank verification is inferred.'","''","''","''",'w.id',"'receipts'")}
   FROM forge_pilots p JOIN sales_quotes q ON q.id=json_extract(p.data_json,'$.annualQuoteId') AND q.opportunity_id=json_extract(p.data_json,'$.annualOpportunityId')
   JOIN sales_workspaces w ON w.id=q.workspace_id AND w.owner_id=p.owner_id AND w.business_id=p.business_id
   JOIN sales_opportunities o ON o.id=q.opportunity_id AND o.workspace_id=w.id AND o.candidate_id=json_extract(p.data_json,'$.candidateId')
   WHERE ${scoped} AND q.status='accepted' AND q.total_cents>COALESCE((SELECT SUM(r.amount_cents) FROM sales_receipts r WHERE r.workspace_id=q.workspace_id AND r.quote_id=q.id AND r.status='recorded'),0)`);
 }
 if(use('annual_onboarding')){
  const scoped=scope('p'),received="COALESCE((SELECT SUM(r.amount_cents) FROM sales_receipts r WHERE r.workspace_id=q.workspace_id AND r.quote_id=q.id AND r.status='recorded'),0)",
   financial=`q.status='accepted' AND ${received}=q.total_cents AND q.total_cents=CAST(round((SELECT json_extract(t.value,'$.annualPriceEur') FROM json_each(p.data_json,'$.annualTiers') t WHERE json_extract(t.value,'$.id')=json_extract(p.data_json,'$.annualTier'))*100) AS INTEGER)`,
   handed="json_type(p.data_json,'$.annualOnboarding.handover')='object'",
   due="COALESCE((SELECT MIN(json_extract(i.value,'$.dueOn')) FROM json_each(p.data_json,'$.annualOnboarding.items') i WHERE json_extract(i.value,'$.status')!='done' AND json_extract(i.value,'$.dueOn')!=''),'')";
  parts.push(`SELECT ${cols("'annual_onboarding:'||p.id",'p.business_id','p.id','annual_onboarding',`CASE WHEN ${handed} THEN 'Review recorded customer handover: ' ELSE 'Prepare annual customer onboarding: ' END||${company}`,"'Review the customer checklist, blockers and annual Sales records. Handover is an owner-recorded review, not automatic account creation or service activation.'",`CASE WHEN ${handed} THEN '' ELSE ${due} END`,"''")}
   FROM forge_pilots p JOIN sales_quotes q ON q.id=json_extract(p.data_json,'$.annualQuoteId') AND q.opportunity_id=json_extract(p.data_json,'$.annualOpportunityId')
   JOIN sales_workspaces w ON w.id=q.workspace_id AND w.owner_id=p.owner_id AND w.business_id=p.business_id
   JOIN sales_opportunities o ON o.id=q.opportunity_id AND o.workspace_id=w.id AND o.candidate_id=json_extract(p.data_json,'$.candidateId')
   WHERE ${scoped} AND p.status='closed' AND (CASE WHEN ${handed} THEN NOT (${financial}) ELSE (q.status IN ('draft','accepted') AND ((${financial}) OR json_type(p.data_json,'$.annualOnboarding.items')='array')) END)`);
 }

 if(use('customer_success')){
  const scoped=scope('p');
  parts.push(`SELECT ${cols("'customer_success:'||p.id",'p.business_id','p.id','customer_success',`CASE WHEN json_extract(p.data_json,'$.customerSuccess.lastReview.health') IN ('at_risk','blocked') THEN 'Review customer risk: ' ELSE 'Customer success review: ' END||${company}`,"COALESCE(json_extract(p.data_json,'$.customerSuccess.lastReview.nextAction'),'Plan the first review of actual customer outcomes after recorded handover. No customer result or renewal is assumed.')","COALESCE(json_extract(p.data_json,'$.customerSuccess.nextReviewOn'),'')","''")}
   FROM forge_pilots p JOIN sales_quotes q ON q.id=json_extract(p.data_json,'$.annualQuoteId') AND q.opportunity_id=json_extract(p.data_json,'$.annualOpportunityId')
   JOIN sales_workspaces w ON w.id=q.workspace_id AND w.owner_id=p.owner_id AND w.business_id=p.business_id
   JOIN sales_opportunities o ON o.id=q.opportunity_id AND o.workspace_id=w.id AND o.candidate_id=json_extract(p.data_json,'$.candidateId')
   WHERE ${scoped} AND p.status='closed' AND json_type(p.data_json,'$.annualOnboarding.handover')='object' AND COALESCE(json_extract(p.data_json,'$.customerSuccess.paused'),0)=0`);
 }

 if(use('annual_renewal')){
  const scoped=scope('p');
  parts.push(`SELECT ${cols("'annual_renewal:'||p.id",'p.business_id','p.id','annual_renewal',`CASE WHEN json_extract(p.data_json,'$.annualTerm.quoteId')!=q.id THEN 'Review changed annual quote link: ' WHEN json_type(p.data_json,'$.annualTerm')='object' THEN 'Review annual renewal: ' ELSE 'Record annual agreement dates: ' END||${company}`,"'Review the recorded agreement, customer evidence and renewal timing. No automatic renewal, cancellation, service activation or payment is performed.'","CASE WHEN json_extract(p.data_json,'$.annualTerm.quoteId')!=q.id THEN '' ELSE COALESCE(json_extract(p.data_json,'$.annualTerm.renewalReview.nextReviewOn'),json_extract(p.data_json,'$.annualTerm.reviewOn'),'') END","''")}
   FROM forge_pilots p JOIN sales_quotes q ON q.id=json_extract(p.data_json,'$.annualQuoteId') AND q.opportunity_id=json_extract(p.data_json,'$.annualOpportunityId')
   JOIN sales_workspaces w ON w.id=q.workspace_id AND w.owner_id=p.owner_id AND w.business_id=p.business_id
   JOIN sales_opportunities o ON o.id=q.opportunity_id AND o.workspace_id=w.id AND o.candidate_id=json_extract(p.data_json,'$.candidateId')
   WHERE ${scoped} AND p.status='closed' AND q.status='accepted' AND json_type(p.data_json,'$.annualOnboarding.handover')='object'
   AND (json_extract(p.data_json,'$.annualTerm.quoteId')!=q.id OR COALESCE(json_extract(p.data_json,'$.annualTerm.renewalReview.decision'),'')!='not_renewing')`);
 }

 if(use('renewal_commercial')){
  const scoped=scope('p'),received="COALESCE((SELECT SUM(r.amount_cents) FROM sales_receipts r WHERE r.workspace_id=q.workspace_id AND r.quote_id=q.id AND r.status='recorded'),0)";
  parts.push(`SELECT DISTINCT ${cols("'renewal_commercial:'||q.id",'p.business_id','q.id','renewal_commercial',"CASE q.status WHEN 'draft' THEN 'Review renewal offer: ' ELSE 'Review renewal payment: ' END||o.company","'Review the exact annual renewal quote in its original Sales workspace. Buyer responses and receipts are owner-recorded; no due date or service renewal is inferred.'","''","''","''",'w.id',"CASE q.status WHEN 'draft' THEN 'quotations' ELSE 'receipts' END")}
   FROM forge_pilots p JOIN json_each(p.data_json,'$.renewalOffers') ro
   JOIN sales_quotes q ON q.id=json_extract(ro.value,'$.quoteId') AND q.opportunity_id=json_extract(ro.value,'$.opportunityId')
   JOIN sales_workspaces w ON w.id=q.workspace_id AND w.owner_id=p.owner_id AND w.business_id=p.business_id
   JOIN sales_opportunities o ON o.id=q.opportunity_id AND o.workspace_id=w.id AND o.candidate_id=json_extract(p.data_json,'$.candidateId')
   WHERE ${scoped} AND p.status='closed' AND (q.status='draft' OR (q.status='accepted' AND ${received}<q.total_cents))`);
 }

}
