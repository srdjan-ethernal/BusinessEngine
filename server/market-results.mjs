import {VISIBLE_MARKETING_FROM} from './marketing-state.mjs';
import {ACTIVE_SALES_SQL} from './sales-state.mjs';
import {hash,today,metricNames,fail} from './market-spec.mjs';
export function createMarketResults({all,one,now}){
 // This token is read before/after calculation and compared inside the same
 // transaction that closes the experiment. A concurrent Sales receipt, review,
 // delivery or upstream reset cannot slip between review and conclusion.
 const dependencySql=`WITH scope AS (SELECT ? AS owner,? AS business),
 campaigns AS (SELECT c.* FROM marketing_campaigns c,scope s WHERE c.owner_id=s.owner AND c.business_id=s.business),
 workspaces AS (SELECT w.* FROM sales_workspaces w,scope s WHERE w.owner_id=s.owner AND w.business_id=s.business)
 SELECT json_array(
 (SELECT json_group_array(json_array(id,revision,run_id)) FROM (SELECT * FROM campaigns ORDER BY id)),
 (SELECT json_group_array(json_array(id,campaign_id,email,created_at)) FROM (SELECT l.* FROM marketing_leads l JOIN campaigns c ON c.id=l.campaign_id ORDER BY l.id)),
 (SELECT json_group_array(json_array(campaign_id,email,qualified,reviewed_at)) FROM (SELECT r.* FROM marketing_lead_reviews r JOIN campaigns c ON c.id=r.campaign_id ORDER BY r.campaign_id,r.email)),
 (SELECT json_group_array(json_array(id,revision,status,source_token)) FROM (SELECT * FROM workspaces ORDER BY id)),
 (SELECT json_group_array(json_array(o.id,o.stage,o.updated_at)) FROM (SELECT o.* FROM sales_opportunities o JOIN workspaces w ON w.id=o.workspace_id ORDER BY o.id) o),
 (SELECT json_group_array(json_array(q.id,q.status,q.created_at,q.accepted_at)) FROM (SELECT q.* FROM sales_quotes q JOIN workspaces w ON w.id=q.workspace_id ORDER BY q.id) q),
 (SELECT json_group_array(json_array(r.id,r.status,r.amount_cents,r.received_on,r.created_at)) FROM (SELECT r.* FROM sales_receipts r JOIN workspaces w ON w.id=r.workspace_id ORDER BY r.id) r),
 (SELECT json_group_array(json_array(o.id,o.status,o.accepted_at)) FROM (SELECT o.* FROM sales_email_outbox o JOIN sales_email_sequences seq ON seq.id=o.sequence_id JOIN workspaces w ON w.id=seq.workspace_id ORDER BY o.id) o),
 (SELECT json_group_array(json_array(stage,status,token)) FROM (SELECT j.* FROM jobs j,scope s WHERE j.owner_id=s.owner AND j.business_id=s.business ORDER BY stage)),
 (SELECT json_group_array(json_array(stage,metadata_json)) FROM (SELECT m.* FROM stage_metadata m,scope s WHERE m.owner_id=s.owner AND m.business_id=s.business ORDER BY stage)),
 (SELECT json_group_array(json_array(stage,generated_at,selected_ids_json)) FROM (SELECT o.* FROM stage_outputs o,scope s WHERE o.owner_id=s.owner AND o.business_id=s.business ORDER BY stage))
 ) AS token`;
 const dependency=async(owner,business)=>({sql:dependencySql,args:[owner,business],value:(await one(dependencySql,owner,business)).token});
 async function catalogue(owner,business){
  const campaigns=await all(`SELECT c.id,c.idea_id AS candidateId,c.content_json,c.catalogue_json ${VISIBLE_MARKETING_FROM} AND c.owner_id=? AND c.business_id=? ORDER BY c.id`,owner,business);
  const leads=await all(`SELECT l.id,c.idea_id AS candidateId,l.name,l.campaign_id AS campaignId FROM marketing_leads l JOIN marketing_campaigns c ON c.id=l.campaign_id WHERE c.owner_id=? AND c.business_id=? AND EXISTS(SELECT 1 ${VISIBLE_MARKETING_FROM} AND c.id=l.campaign_id) ORDER BY l.created_at DESC LIMIT 1000`,owner,business);
  const opportunities=await all(`SELECT o.id,o.candidate_id AS candidateId,o.name,o.stage,o.workspace_id AS workspaceId FROM sales_opportunities o JOIN sales_workspaces w ON w.id=o.workspace_id WHERE w.owner_id=? AND w.business_id=? AND EXISTS(SELECT 1 FROM sales_workspaces WHERE id=w.id AND ${ACTIVE_SALES_SQL}) ORDER BY o.created_at DESC LIMIT 1000`,owner,business);
  return [...campaigns.map(c=>({kind:'campaign',id:c.id,candidateId:c.candidateId,label:'Marketing campaign · candidate '+c.candidateId,assetHash:hash([c.content_json,c.catalogue_json])})),...leads.map(l=>({kind:'lead',...l,label:'Enquiry · '+l.name})),...opportunities.map(o=>({kind:'opportunity',...o,label:'Sales · '+o.name+' · '+o.stage}))];
 }
 async function calculate(owner,business,e){
  const before=await dependency(owner,business);
  const at=now(),start=e.startedAt,end=e.endedAt||at,startDay=start?today(start):'',endDay=today(end),inWindow=t=>!!start&&Number.isFinite(t)&&t>=start&&t<=end;
  const links=await all('SELECT * FROM market_source_links WHERE experiment_id=? ORDER BY id',e.id),available=await catalogue(owner,business),gaps=[];
  if(!start)gaps.push('The experiment has not started; no measurement window exists.');
  if(start&&today(at)>e.data.deadline)gaps.push('The planned review deadline has passed. These current measurements include the period until conclusion, not a reconstructed deadline snapshot.');
  const thesis=await one('SELECT id FROM project_theses WHERE owner_id=? AND business_id=? ORDER BY version DESC LIMIT 1',owner,business);if(thesis&&thesis.id!==e.data.thesisId)gaps.push('The business thesis changed after this test was planned. Review the original tested context.');
  const active=links.filter(l=>!l.excluded_at),usable=[],unavailable=new Set();
  for(const l of active){const source=available.find(s=>s.kind===l.kind&&s.id===l.source_id);if(!source){unavailable.add(l.kind);gaps.push('A linked '+l.kind+' is no longer current. Historical attribution is retained.');continue;}const captured=JSON.parse(l.context_json);if(captured.assetHash&&captured.assetHash!==source.assetHash)gaps.push('A linked campaign website or offer catalogue changed after association.');usable.push({...l,source});}
  const leadIds=new Set(),opportunityIds=new Set();let marketingMeasured=false,salesMeasured=false;
  for(const l of usable){if(l.kind==='campaign'){marketingMeasured=true;for(const x of await all('SELECT id FROM marketing_leads WHERE campaign_id=?',l.source_id))leadIds.add(x.id);}if(l.kind==='lead'){marketingMeasured=true;leadIds.add(l.source_id);}if(l.kind==='opportunity'){salesMeasured=true;opportunityIds.add(l.source_id);}}
  const qualified=new Set(),qualifiedBaseline=new Set();
  for(const id of leadIds){const l=await one('SELECT l.*,r.qualified,r.reviewed_at FROM marketing_leads l LEFT JOIN marketing_lead_reviews r ON r.campaign_id=l.campaign_id AND r.email=lower(trim(l.email)) WHERE l.id=?',id);if(!l||!l.qualified)continue;if(inWindow(l.created_at)&&l.reviewed_at<=end)qualified.add(l.email.trim().toLowerCase());else if(start&&l.created_at<start)qualifiedBaseline.add(l.email.trim().toLowerCase());}
  let offers=0,accepted=0,provider=0,won=0,receipts=0,oldOffers=0,oldReceipts=0;
  for(const id of opportunityIds){const o=await one('SELECT * FROM sales_opportunities WHERE id=?',id);if(!o)continue;
   for(const q of await all('SELECT * FROM sales_quotes WHERE workspace_id=? AND opportunity_id=?',o.workspace_id,id)){
    if(q.status!=='cancelled'){if(inWindow(q.created_at))offers++;else if(start&&q.created_at<start)oldOffers++;}
    if(q.status==='accepted'){if(inWindow(q.accepted_at))accepted++;else if(q.accepted_at==null)gaps.push('An accepted quotation has no acceptance timestamp.');}
    const mail=await one("SELECT MIN(out.accepted_at) AS at FROM sales_email_outbox out JOIN sales_email_sequences seq ON seq.id=out.sequence_id JOIN sales_ai_jobs job ON job.id=seq.job_id WHERE seq.workspace_id=? AND seq.opportunity_id=? AND job.quote_id=? AND out.ordinal=0 AND out.status IN ('accepted','delivered')",o.workspace_id,id,q.id);if(inWindow(mail?.at))provider++;
    for(const r of await all("SELECT * FROM sales_receipts WHERE workspace_id=? AND quote_id=? AND status='recorded'",o.workspace_id,q.id)){if(inWindow(r.created_at)&&r.received_on>=startDay&&r.received_on<=endDay)receipts+=r.amount_cents;else if(start&&(r.created_at<start||r.received_on<startDay))oldReceipts+=r.amount_cents;}
   }
   if(o.stage==='won'){const milestone=await one("SELECT MIN(created_at) AS at FROM sales_activities WHERE workspace_id=? AND opportunity_id=? AND event IN ('opportunity_created','opportunity_updated') AND json_extract(details_json,'$.stage')='won'",o.workspace_id,id);if(milestone?.at==null)gaps.push('A won deal has no recorded won milestone.');else if(inWindow(milestone.at))won++;}
  }
  // Only explicitly reviewed shared summaries enter team metrics. Raw interviews,
  // including private interviews owned by the reader, never enter this payload.
  const publications=await all('SELECT p.evidence_id,p.data_json,p.created_at FROM market_interview_publications p JOIN market_interviews i ON i.id=p.interview_id WHERE i.experiment_id=? AND p.active=1 ORDER BY p.evidence_id',e.id);
  const shared=publications.map(p=>({evidenceId:p.evidence_id,...JSON.parse(p.data_json)})).filter(p=>start&&p.conductedOn>=startDay&&p.conductedOn<=endDay);
  const observations=await all('SELECT id,value,observed_on AS observedOn,note,evidence_id AS evidenceId,created_at AS recordedAt FROM market_observations WHERE experiment_id=? ORDER BY created_at DESC,id DESC',e.id);
  const manual=observations.find(o=>inWindow(o.recordedAt)&&o.observedOn>=startDay&&o.observedOn<=endDay);
  const values={interviews_completed:shared.length?shared.length:null,positive_interviews:shared.length?shared.filter(p=>p.outcome==='supports').length:null,qualified_enquiries:marketingMeasured?qualified.size:null,offers_prepared:salesMeasured?offers:null,accepted_quotes:salesMeasured?accepted:null,provider_accepted_offers:salesMeasured?provider:null,won_deals:salesMeasured?won:null,received_cents:salesMeasured?receipts:null,manual:manual?.value??null};
  if(unavailable.has('campaign')||unavailable.has('lead'))values.qualified_enquiries=null;
  if(unavailable.has('opportunity'))for(const k of ['offers_prepared','accepted_quotes','provider_accepted_offers','won_deals','received_cents'])values[k]=null;
  if(!start)for(const k of Object.keys(values))values[k]=null;
  const criteria=e.data.criteria.map(c=>({...c,label:metricNames[c.metric],value:values[c.metric],status:values[c.metric]===null?'no_data':(c.operator==='at_least'?values[c.metric]>=c.target:values[c.metric]<=c.target)?'pass':'fail'}));
  for(const c of criteria.filter(c=>c.status==='no_data'))gaps.push('No measured data for '+c.label+'.');
  const result={experimentId:e.id,version:e.version,testedVersion:e.context.testedVersion||null,window:{startedAt:start,endedAt:e.endedAt||null,throughDate:endDay},criteria,values,status:gaps.length?'inconclusive':criteria.every(c=>c.status==='pass')?'pass':'fail',baseline:{qualifiedEnquiries:qualifiedBaseline.size,quotationDrafts:oldOffers,receivedCents:oldReceipts},sources:links.map(l=>{const captured=JSON.parse(l.context_json),base=encodeURIComponent(business);return {id:l.id,kind:l.kind,sourceId:l.source_id,label:captured.label||l.kind,href:l.kind==='opportunity'?'#sales/'+base+'/pipeline/'+captured.workspaceId:'#project/'+base+'/3/leads/'+(l.kind==='campaign'?l.source_id:captured.campaignId+'/'+l.source_id),excludedAt:l.excluded_at,excludeReason:l.exclude_reason,available:available.some(s=>s.kind===l.kind&&s.id===l.source_id)};}),sharedInterviews:shared,observations,gaps:[...new Set(gaps)],notice:'Owner-recorded observations and explicit attribution; no causal or independent verification. Interview dates have day-level precision; missing shared summaries are unknown, not zero interviews. Provider acceptance is not delivery or customer acceptance. Quotations are not revenue. Only recorded, non-void receipts count as receipts. Budget is a plan, not measured spend. Private interview notes are excluded.'};
  // Source details that affect review must invalidate a stale conclusion even if
  // an aggregate stays unchanged. No wall-clock millisecond in the digest.
  const after=await dependency(owner,business);if(before.value!==after.value)fail('Commercial records changed during calculation. Refresh the results.',409);
  result.fingerprint=hash({...result,commercialRevision:hash(after.value),qualified:[...qualified].sort(),leadIds:[...leadIds].sort(),opportunityIds:[...opportunityIds].sort(),publicationIds:publications.map(p=>p.evidence_id)});Object.defineProperty(result,'dependency',{value:after});return result;
 }
 return {catalogue,calculate};
}
