import {ACTIVE_SALES_SQL} from './sales-state.mjs';

// Read the actual annual quote and its receipts in one SQLite snapshot. Pilot
// receipts are never counted here. No subscription or bank state is inferred.
export function createAnnualOfferReader({db}){
 const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 async function read(owner,business,data){
  if(!data.annualQuoteId)return null;
  const q=await one(`SELECT q.id,q.reference,q.status,q.total_cents,q.valid_until,w.id AS workspace_id,w.revision AS workspace_revision,
   EXISTS(SELECT 1 FROM sales_workspaces WHERE id=w.id AND ${ACTIVE_SALES_SQL}) AS is_current,
   COALESCE((SELECT SUM(r.amount_cents) FROM sales_receipts r WHERE r.workspace_id=q.workspace_id AND r.quote_id=q.id AND r.status='recorded'),0) AS received_cents,
   (SELECT COUNT(*) FROM sales_receipts r WHERE r.workspace_id=q.workspace_id AND r.quote_id=q.id AND r.status='voided') AS voided_receipts
   FROM sales_quotes q JOIN sales_workspaces w ON w.id=q.workspace_id JOIN sales_opportunities o ON o.workspace_id=q.workspace_id AND o.id=q.opportunity_id
   WHERE w.owner_id=? AND w.business_id=? AND q.id=? AND q.opportunity_id=? AND o.candidate_id=?`,owner,business,data.annualQuoteId,data.annualOpportunityId||'',data.candidateId);
  if(!q)return {state:'unavailable',quoteId:data.annualQuoteId,available:false,notice:'The linked annual quote is unavailable in this company/project or does not match the saved opportunity and candidate.'};
  const total=Number(q.total_cents),received=Number(q.received_cents),valid=Number.isSafeInteger(total)&&Number.isSafeInteger(received)&&total>0&&received>=0;
  const tier=data.annualTiers.find(t=>t.id===data.annualTier),frozen=tier?Math.round(tier.annualPriceEur*100):null;
  const state=!valid?'needs_review':received>total?'overpaid':q.status==='accepted'?(received===0?'accepted_unpaid':received<total?'accepted_partial':'accepted_paid'):q.status;
  return {available:true,state,quoteId:q.id,reference:q.reference,quoteStatus:q.status,workspaceId:q.workspace_id,workspaceRevision:q.workspace_revision,current:!!q.is_current,
   totalCents:valid?total:null,receivedCents:valid?received:null,balanceCents:valid&&q.status==='accepted'?Math.max(0,total-received):null,overpaidCents:valid?Math.max(0,received-total):null,
   voidedReceiptCount:Number(q.voided_receipts),validUntil:q.valid_until||null,tierId:data.annualTier,tierName:tier?.name||'Unknown frozen tier',frozenAnnualCents:frozen,priceMatchesFrozenTier:valid&&frozen!==null&&total===frozen,
   notice:'Buyer decisions and receipts are owner-recorded. Voided receipts are excluded. An annual payment does not activate service, establish renewal revenue or move money.'};
 }
 async function unchanged(owner,business,offer){if(!offer?.available)return true;const row=await one('SELECT revision FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=?',owner,business,offer.workspaceId);return row?.revision===offer.workspaceRevision;}
 return {read,unchanged};
}

export function annualOfferTotals(pilots){
 const seen=new Set(),out={offers:0,acceptedCents:0,receivedCents:0,balanceCents:0,reviewCount:0};
 for(const p of pilots){const a=p.annualOffer;if(!a)continue;if(!a.available){out.reviewCount++;continue;}if(seen.has(a.quoteId))continue;seen.add(a.quoteId);out.offers++;
  if(a.totalCents===null||a.receivedCents===null){out.reviewCount++;continue;}if(a.quoteStatus==='accepted'){out.acceptedCents+=a.totalCents;out.balanceCents+=a.balanceCents;}out.receivedCents+=a.receivedCents;if(!a.priceMatchesFrozenTier||a.overpaidCents>0)out.reviewCount++;
 }
 return out;
}
