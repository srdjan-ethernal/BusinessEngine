import {randomUUID,createHash} from 'node:crypto';
import {FORGE_RULES,FORGE_DIRECTIVE,forgeVentureSchema,validateForgeVenture} from './forge-policy.mjs';
import {validateSchema} from './openai-client.mjs';
import {ACTIVE_SALES_SQL} from './sales-state.mjs';
import {pilotProgressReport} from './pilot-report.mjs';
import {renderPilotReportPdf} from './dossier-pdf.mjs';
import {createAnnualOfferReader,annualOfferTotals} from './annual-offer.mjs';
import {onboardingItems,onboardingState} from './annual-onboarding.mjs';
import {CUSTOMER_HEALTH,customerSuccessState} from './customer-success.mjs';
import {annualTermState} from './annual-term.mjs';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const fields=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))fail(400,'Unsupported FORGE input fields.');};
const text=(v,label,min=0,max=1000)=>{if(typeof v!=='string'||v.trim().length<min||v.length>max)fail(400,'Enter a valid '+label+'.');return v.trim();};
const date=(v,label)=>{if(typeof v!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail(400,'Enter a valid '+label+'.');return v;};
const addDays=(v,n)=>new Date(Date.parse(v+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const cents=n=>{if(typeof n!=='number'||!Number.isFinite(n)||n<=0||n>100000000||Math.abs(n*100-Math.round(n*100))>0.00001)fail(400,'Prices must be positive EUR amounts with at most two decimal places.');return Math.round(n*100);};
export function modelReadiness(blueprint){const e=blueprint?.modelEvidence;return !!e&&['evaluated','deployed'].includes(e.status)&&e.attested===true&&['artifactRef','version','owner','rightsEvidence','dataRightsEvidence','evaluationEvidence'].every(k=>typeof e[k]==='string'&&e[k].trim().length>=5);}
export function pilotCommission(p){const eligible=p.status==='closed'&&p.data.partner&&p.data.payment?.amountCents===p.data.grossCents&&!p.data.refund&&!p.data.claim;return {basis:'gross_paid_pilot',basisPoints:5000,grossCents:p.data.grossCents,eligible:!!eligible,amountCents:eligible?Math.round(p.data.grossCents/2):0,rounding:'nearest cent, half up',paid:!!p.data.commissionPayment};}
export function createForgeService({db,now=Date.now}){
 const st=(sql,...v)=>db.prepare(sql).bind(...v),one=(sql,...v)=>st(sql,...v).first(),all=async(sql,...v)=>(await st(sql,...v).all()).results||[];
 const annualOffers=createAnnualOfferReader({db});
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Belgrade',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now()));
 const latest=async(owner,id)=>{const r=await one('SELECT * FROM forge_blueprints WHERE owner_id=? AND business_id=? ORDER BY version DESC LIMIT 1',owner,id);return r?{id:r.id,version:r.version,data:JSON.parse(r.data_json),actorId:r.actor_id,savedAt:r.created_at}:null;};
 const pilot=row=>row?{id:row.id,status:row.status,data:JSON.parse(row.data_json),blueprintId:row.blueprint_id,createdAt:row.created_at,updatedAt:row.updated_at}:null;
 const getPilot=async(owner,id,pid)=>{const p=pilot(await one('SELECT * FROM forge_pilots WHERE owner_id=? AND business_id=? AND id=?',owner,id,pid));if(!p)fail(404,'Pilot not found in this project.');return p;};
 async function customerEditor(owner,record,pid,mode='onboarding'){
  const revision=Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)||0,p=await getPilot(owner,record.id,pid),annualOffer=await annualOffers.read(owner,record.id,p.data);
  if(Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)!==revision||!await annualOffers.unchanged(owner,record.id,annualOffer))fail(409,'The pilot or annual Sales records changed. Reload this customer workspace.');
  return {revision,today:today(),pilot:{id:p.id,buyerCompany:p.data.buyerCompany},annualOffer,...(mode==='term'?annualTermState(p,annualOffer,!!record.archivedAt,today()):mode==='success'?customerSuccessState(p,annualOffer,!!record.archivedAt):onboardingState(p,annualOffer,!!record.archivedAt))};
 }
 async function renewalOffers(owner,record,p){return Promise.all((p.data.renewalOffers||[]).map(async offer=>({...offer,annualOffer:await annualOffers.read(owner,record.id,{...p.data,annualQuoteId:offer.quoteId,annualOpportunityId:offer.opportunityId,annualTier:offer.tierId}),sourceChanged:offer.sourceTermVersion!==p.data.annualTerm?.version||offer.sourceQuoteId!==p.data.annualQuoteId})));}
 async function renewalEditor(owner,record,pid){
  const revision=Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)||0,p=await getPilot(owner,record.id,pid),sourceAnnualOffer=await annualOffers.read(owner,record.id,p.data),offers=await renewalOffers(owner,record,p),term=p.data.annualTerm||null,state=annualTermState(p,sourceAnnualOffer,!!record.archivedAt,today());
  if(Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)!==revision||!await annualOffers.unchanged(owner,record.id,sourceAnnualOffer))fail(409,'The source agreement changed. Reload renewal offers.');
  for(const o of offers)if(!await annualOffers.unchanged(owner,record.id,o.annualOffer))fail(409,'Renewal Sales records changed. Reload renewal offers.');
  for(const o of offers)o.canWithdraw=!record.archivedAt&&p.status==='closed'&&!!o.annualOffer?.available&&o.annualOffer.quoteStatus==='draft'&&o.annualOffer.receivedCents===0;
  const blocked=offers.some(o=>!o.annualOffer?.available||!['rejected','cancelled'].includes(o.annualOffer.quoteStatus)||o.annualOffer.receivedCents!==0);const target=await one('SELECT id,candidates_json FROM sales_workspaces WHERE owner_id=? AND business_id=? AND '+ACTIVE_SALES_SQL,owner,record.id),currentSales=!!target&&JSON.parse(target.candidates_json).some(c=>c.id===p.data.candidateId);
  return {revision,pilot:{id:p.id,buyerCompany:p.data.buyerCompany},term,sourceAnnualOffer,offers,totals:annualOfferTotals(offers),tiers:p.data.annualTiers,financialNeedsReview:state.financialNeedsReview,
   canCreate:state.canEdit&&!!term&&!state.quoteChanged&&term.renewalReview?.decision!=='not_renewing'&&!blocked&&currentSales,
   blocker:!state.canEdit?'An active project, recorded handover and available accepted source annual quote are required.':!term||state.quoteChanged?'Record and review the agreement dates for this source quote first.':term.renewalReview?.decision==='not_renewing'?'The latest customer intent is non-renewal. Record a later reviewed follow-up before preparing another proposal.':!currentSales?'Open a current Sales workspace containing this pilot candidate before creating a renewal proposal.':blocked?'A renewal offer is open, accepted, unresolved or has recorded receipts. Review that exact Sales quote first.':'',
   notice:'Renewal proposals use the three frozen annual tiers and separate Sales opportunities. Creating a draft does not send it, renew service, advance agreement dates, charge money or earn a referral share.'};
 }
 const assessmentContext=p=>({status:p.status,claimRecordedAt:p.data.claim?.recordedAt||null,assessmentAt:p.data.assessment?.assessedAt||null});
 async function assessmentEditor(owner,record,pid){
  const revision=Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)||0,p=await getPilot(owner,record.id,pid),day=today();
  const currentRevision=Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)||0;
  if(revision!==currentRevision)fail(409,'The pilot changed while its assessment was read. Reopen the editor.');
  const editable=!record.archivedAt&&['active','claim_open'].includes(p.status),draft=p.data.assessmentDraft||null;
  return {revision,project:{id:record.id,archived:!!record.archivedAt},pilot:{id:p.id,buyerCompany:p.data.buyerCompany,status:p.status,criteria:p.data.criteria,endsOn:p.data.endsOn||null},draft,previousAssessment:p.data.assessment||null,claim:p.data.claim||null,canSave:editable,canFinalize:editable&&!!p.data.endsOn&&day>=p.data.endsOn,today:day,draftContextChanged:!!draft&&hash(draft.context||{})!==hash(assessmentContext(p)),notice:'A saved draft is preparation, not a completed assessment. It changes no pilot outcome, guarantee, receipt or referral eligibility. Finalization requires every criterion, evidence and explicit review after delivery ends.'};
 }
 async function context(owner,id){const b=await latest(owner,id);return {rules:FORGE_RULES,directive:FORGE_DIRECTIVE,blueprint:b,modelReady:modelReadiness(b?.data),modelReadinessNotice:'Owner-attested model evidence, not an independent verification of weights, ownership or benchmark results.'};}
 async function pilotDossier(owner,record,pid,{offset=0,expectedRevision=null,expectedSalesRevision=null,history=true,exportAll=false}={}){
  const revision=Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)||0;
  if(expectedRevision!==null&&revision!==expectedRevision)fail(409,'The pilot ledger changed. Reopen the dossier before reading more history.');
  const p=await getPilot(owner,record.id,pid),blueprint=await one('SELECT id,version,created_at AS savedAt FROM forge_blueprints WHERE owner_id=? AND business_id=? AND id=?',owner,record.id,p.blueprintId);
  const annualOffer=await annualOffers.read(owner,record.id,p.data);
  if(expectedSalesRevision!==null&&annualOffer?.workspaceRevision!==expectedSalesRevision)fail(409,'The annual Sales records changed. Reload the dossier before downloading or paging.');
  const total=history?Number((await one('SELECT COUNT(*) AS n FROM forge_events WHERE owner_id=? AND business_id=? AND pilot_id=?',owner,record.id,pid))?.n)||0:0;
  if(exportAll&&total>2000)fail(422,'This pilot has more than 2,000 history entries. Download the project ledger or read the dossier history in pages.');
  const rows=history?await all('SELECT request_id AS id,kind,snapshot_json,actor_id AS actorId,created_at AS createdAt FROM forge_events WHERE owner_id=? AND business_id=? AND pilot_id=? ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?',owner,record.id,pid,exportAll?2000:50,offset):[];
  const currentRevision=Number((await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision)||0;
  if(currentRevision!==revision)fail(409,'The pilot ledger changed while this dossier was read. Reopen it for a consistent snapshot.');
  if(!await annualOffers.unchanged(owner,record.id,annualOffer))fail(409,'The annual Sales records changed while this dossier was read. Reload for a consistent snapshot.');
  const project={id:record.id,name:record.params.name,revision:record.revision,archived:!!record.archivedAt},generatedAt=new Date(now()).toISOString();
  return {application:'FORGE',schema:1,revision,generatedAt,project,annualOffer,pilot:{...p,commission:pilotCommission(p)},blueprint:blueprint||null,report:pilotProgressReport({project,pilot:p,blueprintVersion:blueprint?.version,revision,generatedAt,annualOffer}),timeline:{items:rows.map(r=>({id:r.id,kind:r.kind,actorId:r.actorId,createdAt:r.createdAt,snapshot:JSON.parse(r.snapshot_json)})),total,offset,nextOffset:offset+rows.length<total?offset+rows.length:null},notice:'Internal pilot dossier. History, references and model evidence may contain private information. The PDF omits referral identities, payouts, bank references and raw model evidence; review all free-text evidence before sharing. Reads create no AI call, email, payment or ledger entry.'};
 }
 async function snapshot(owner,record){const c=await context(owner,record.id),p=await all('SELECT * FROM forge_pilots WHERE owner_id=? AND business_id=? ORDER BY created_at DESC,id',owner,record.id);const candidates=[];for(const output of await all('SELECT ideas_json FROM stage_outputs WHERE owner_id=? AND business_id=? ORDER BY stage',owner,record.id))for(const idea of JSON.parse(output.ideas_json))if(!candidates.some(c=>c.id===idea.id))candidates.push({id:idea.id,name:idea.name,venture:idea.plan?.forgeVenture||null});return {candidates,schema:1,project:{id:record.id,name:record.params.name,archived:!!record.archivedAt,adopted:record.params.forgePolicyVersion===1},revision:(await one('SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?',owner,record.id))?.revision||0,...c,blueprints:await all('SELECT id,version,actor_id AS actorId,created_at AS savedAt FROM forge_blueprints WHERE owner_id=? AND business_id=? ORDER BY version DESC',owner,record.id),partners:await all('SELECT id,name,company,email,active FROM forge_partners WHERE owner_id=? AND business_id=? ORDER BY name,id',owner,record.id),pilots:await Promise.all(p.map(async r=>{const x=pilot(r);return {...x,commission:pilotCommission(x),annualOffer:await annualOffers.read(owner,record.id,x.data)};})),salesReady:!!await one('SELECT id FROM sales_workspaces WHERE owner_id=? AND business_id=? AND '+ACTIVE_SALES_SQL,owner,record.id),notice:'Commercial actions create reviewed drafts or owner-recorded ledger entries. No payment, refund, partner payout, publication or email is executed by this module.'};}
 async function change(owner,record,body,kind,actor,build){
  if(typeof body.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)fail(400,'Use a stable save ID and current FORGE revision.');
  const {expectedRevision,...payload}=body,digest=hash({kind,actor,payload}),previous=await one('SELECT payload_hash,result_json FROM forge_events WHERE owner_id=? AND business_id=? AND request_id=?',owner,record.id,body.requestId);
  if(previous){if(previous.payload_hash!==digest)fail(409,'This request ID belongs to different content.');return json({...JSON.parse(previous.result_json),reused:true});}
  if(record.archivedAt)fail(409,'Restore the project before changing its operating model or pilots.');
  if(record.params.forgePolicyVersion!==1)fail(409,'Adopt the FORGE rules in project parameters first. Existing saved work remains readable.');
  const token=randomUUID(),guard='EXISTS(SELECT 1 FROM forge_projects WHERE owner_id=? AND business_id=? AND mutation_token=?)',args=[owner,record.id,token],at=now();
  const {queries,result,saved,precondition}=await build(guard,args,at);
  let updates;try{updates=await db.batch([
   st("INSERT INTO forge_projects(owner_id,business_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0) ON CONFLICT DO NOTHING",owner,record.id,owner,record.id),
   st("UPDATE forge_projects SET revision=revision+1,mutation_token=? WHERE owner_id=? AND business_id=? AND revision=? AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0 AND json_extract(record_json,'$.params.forgePolicyVersion')=1)"+(precondition?' AND '+precondition.sql:''),token,owner,record.id,expectedRevision,owner,record.id,...(precondition?.args||[])),
   ...queries,st(`INSERT INTO forge_events(owner_id,business_id,request_id,payload_hash,kind,pilot_id,result_json,snapshot_json,actor_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,owner,record.id,body.requestId,digest,kind,result.pilotId||null,JSON.stringify(result),JSON.stringify(saved),actor,at,...args)
  ]);}catch(e){if(/UNIQUE constraint failed/.test(e.message))fail(409,'This FORGE save conflicts with another update. Refresh before continuing.');throw e;}
  if(!updates[1].meta?.changes){const replay=await one('SELECT payload_hash,result_json FROM forge_events WHERE owner_id=? AND business_id=? AND request_id=?',owner,record.id,body.requestId);if(replay?.payload_hash===digest)return json({...JSON.parse(replay.result_json),reused:true});fail(409,'The operating model, Sales workspace or project changed. Refresh before saving.');}
  return json(result,201);
 }
 async function input(request){if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415,'Use JSON for FORGE changes.');const raw=await request.text();if(Buffer.byteLength(raw)>40000)fail(413,'FORGE input is too large.');try{return JSON.parse(raw);}catch{fail(400,'Enter valid FORGE JSON.');}}
 function blueprintData(data){
  fields(data,['venture','modelEvidence','candidateId']);if(data.candidateId!==undefined&&data.candidateId!==null&&(!Number.isInteger(data.candidateId)||data.candidateId<1||data.candidateId>100))fail(400,'Choose a saved candidate or a project-level operating model.');try{validateSchema(data.venture,forgeVentureSchema);validateForgeVenture(data.venture);}catch(e){fail(400,e.message);}
  cents(data.venture.paidPilot.grossPriceEur);data.venture.annualTiers.forEach(t=>cents(t.annualPriceEur));
  const e=data.modelEvidence;fields(e,['status','artifactRef','version','owner','rightsEvidence','dataRightsEvidence','evaluationEvidence','attested']);if(!['planned','training','evaluated','deployed'].includes(e.status)||typeof e.attested!=='boolean')fail(400,'Record the actual proprietary-model status and evidence attestation.');
  const modelEvidence={status:e.status,attested:e.attested,...Object.fromEntries(['artifactRef','version','owner','rightsEvidence','dataRightsEvidence','evaluationEvidence'].map(k=>[k,text(e[k],'model evidence',0,1500)]))};
  if(['evaluated','deployed'].includes(e.status)&&!modelReadiness({modelEvidence}))fail(400,'An evaluated/deployed proprietary model requires an owner attestation, artifact/version, ownership/licence, data-rights and evaluation evidence. An API key or prompt alone is insufficient; domain RAG must record owned data/pipeline assets and evaluation.');
  return {candidateId:data.candidateId??null,venture:data.venture,modelEvidence};
 }
 function terms(v,startOn){const p=v.paidPilot;return {grossCents:cents(p.grossPriceEur),currency:'EUR',scope:p.scope,criteria:p.criteria,durationDays:p.durationDays,assessmentWindowDays:p.assessmentWindowDays,guarantee:p.guarantee,startOn,assessmentDeadline:addDays(startOn,p.durationDays+p.assessmentWindowDays),annualTiers:v.annualTiers,referralBasisPoints:5000};}
 function contractText(p,kind,tier,period){if(kind==='renewal')return 'ANNUAL B2B RENEWAL PROPOSAL · '+tier.name+' · '+tier.scope+' · '+tier.limits+'\nProposed period (inclusive): '+period.startsOn+' to '+period.endsOn+'. Source agreement version '+period.sourceTermVersion+'.\nOne annual price for the proposed year. Buyer decision, service dates, renewal contract and tax treatment require review. This draft does not renew or activate service, send email or charge money. Paid pilot: '+p.id;return kind==='pilot'?'PAID B2B PILOT · '+p.data.scope+'\nCriteria agreed before the pilot: '+p.data.criteria.map(c=>c.metric+'; baseline '+c.baseline+'; target '+c.target+'; method '+c.measurement).join('\n')+'\nFull refund of the gross pilot price if agreed success criteria are not met. Planned duration '+p.data.durationDays+' days; assessment/claim deadline '+p.data.assessmentDeadline+'. Agreement: '+p.data.agreementReference+'. No annual subscription is charged automatically.':'ANNUAL B2B SUBSCRIPTION · '+tier.name+' · '+tier.scope+' · '+tier.limits+'\n12-month subscription, annual price payable for one year. Renewal, service start, tax treatment and final contract require buyer review. This draft does not activate a subscription or charge a card. Successful paid pilot: '+p.id;}
 async function issueQuote(owner,record,p,kind,tierId,guard,args,at,period=null){
  const annualKind=kind!=='pilot';
  const w=await one('SELECT * FROM sales_workspaces WHERE owner_id=? AND business_id=? AND '+ACTIVE_SALES_SQL,owner,record.id);if(!w)fail(409,'Open the current Sales workspace after Marketing before issuing a pilot or annual offer.');
  const candidates=JSON.parse(w.candidates_json),candidateId=p.data.candidateId;if(!candidates.some(c=>c.id===candidateId))fail(409,'The pilot candidate is not in the current Sales workspace.');
  const tier=annualKind?p.data.annualTiers.find(t=>t.id===tierId):null;if(annualKind&&!tier)fail(400,'Choose one of the three frozen annual tiers.');
  const existingOpportunity=kind==='pilot'&&!p.data.opportunityId?await one("SELECT id FROM sales_opportunities WHERE workspace_id=? AND candidate_id=? AND lower(trim(email))=lower(trim(?)) AND stage NOT IN ('won','lost') ORDER BY created_at LIMIT 1",w.id,candidateId,p.data.buyerEmail):null;const quoteId=randomUUID(),opportunityId=annualKind?randomUUID():p.data.opportunityId||existingOpportunity?.id||randomUUID(),amount=kind==='pilot'?p.data.grossCents:cents(tier.annualPriceEur),reference='F-'+quoteId.slice(0,8).toUpperCase(),notes=contractText(p,kind,tier,period),salesToken=randomUUID();
  const salesGuard='EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND mutation_token=?)',salesArgs=[w.id,salesToken];
  const queries=[st(`UPDATE sales_workspaces SET revision=revision+1,mutation_token=?,updated_at=? WHERE id=? AND revision=? AND ${ACTIVE_SALES_SQL} AND ${guard}`,salesToken,at,w.id,w.revision,...args)];
  if(annualKind||!p.data.opportunityId&&!existingOpportunity)queries.push(st(`INSERT INTO sales_opportunities(id,workspace_id,candidate_id,name,company,email,stage,estimated_cents,notes,created_at,updated_at) SELECT ?,?,?,?,?,?,'proposal',?,?,?,? WHERE ${guard} AND ${salesGuard}`,opportunityId,w.id,candidateId,p.data.buyerName,p.data.buyerCompany,p.data.buyerEmail,amount,kind==='renewal'?'FORGE annual renewal proposal; source term v'+period.sourceTermVersion+'; paid pilot '+p.id:'FORGE paid-pilot entry; contract '+p.id,at,at,...args,...salesArgs));
  if(existingOpportunity)queries.push(st(`UPDATE sales_opportunities SET company=?,name=?,updated_at=? WHERE id=? AND workspace_id=? AND ${guard} AND ${salesGuard}`,p.data.buyerCompany,p.data.buyerName,at,opportunityId,w.id,...args,...salesArgs));
  queries.push(st(`INSERT INTO sales_quotes(id,workspace_id,opportunity_id,reference,items_json,total_cents,valid_until,notes,created_at,updated_at) SELECT ?,?,?,?,?,?,'',?,?,? WHERE ${guard} AND ${salesGuard}`,quoteId,w.id,opportunityId,reference,JSON.stringify([{description:kind==='pilot'?'Paid pilot · '+p.data.scope:tier.name+(kind==='renewal'?' · annual renewal '+period.startsOn+' to '+period.endsOn:' · 12-month subscription'),quantity:1,unitPriceCents:amount}]),amount,notes,at,at,...args,...salesArgs));
  return {queries,quoteId,opportunityId,workspaceId:w.id,precondition:{sql:'EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND revision=? AND '+ACTIVE_SALES_SQL+')',args:[w.id,w.revision]}};
 }
 async function handle(request,owner,record,suffix,actorId){
  const actor=actorId||owner;if(request.method==='GET'){
   if(suffix==='forge'){const out=await snapshot(owner,record);return json({...out,annualTotals:annualOfferTotals(out.pilots)});}
   if(suffix==='forge/export')return json({application:'FORGE',exportedAt:now(),...await snapshot(owner,record),events:await all('SELECT kind,pilot_id AS pilotId,snapshot_json AS snapshotJson,actor_id AS actorId,created_at AS createdAt FROM forge_events WHERE owner_id=? AND business_id=? ORDER BY created_at,request_id',owner,record.id)});
   const renewals=/^forge\/pilots\/([a-f0-9-]{36})\/renewal-offers$/.exec(suffix);if(renewals)return json(await renewalEditor(owner,record,renewals[1]));
   const term=/^forge\/pilots\/([a-f0-9-]{36})\/annual-term$/.exec(suffix);if(term)return json(await customerEditor(owner,record,term[1],'term'));
   const success=/^forge\/pilots\/([a-f0-9-]{36})\/customer-success$/.exec(suffix);if(success)return json(await customerEditor(owner,record,success[1],'success'));
   const onboarding=/^forge\/pilots\/([a-f0-9-]{36})\/onboarding$/.exec(suffix);if(onboarding)return json(await customerEditor(owner,record,onboarding[1]));
   const assessment=/^forge\/pilots\/([a-f0-9-]{36})\/assessment$/.exec(suffix);if(assessment)return json(await assessmentEditor(owner,record,assessment[1]));
   const dossier=/^forge\/pilots\/([a-f0-9-]{36})\/(dossier|pdf|export)$/.exec(suffix);
   if(dossier){
    const q=new URL(request.url).searchParams;
    for(const k of q.keys())if(!['offset','revision','salesRevision'].includes(k)||k==='offset'&&dossier[2]!=='dossier'||q.getAll(k).length!==1)fail(400,'Use valid pilot history filters.');
    const offset=q.get('offset')||'0',revision=q.get('revision'),salesRevision=q.get('salesRevision');
    if(!/^\d{1,6}$/.test(offset)||Number(offset)>100000||revision!==null&&(!/^\d{1,10}$/.test(revision)||!Number.isSafeInteger(Number(revision)))||Number(offset)>0&&revision===null||salesRevision!==null&&!/^\d{1,10}$/.test(salesRevision))fail(400,'Use the saved revision when paging pilot history.');
    const out=await pilotDossier(owner,record,dossier[1],{offset:Number(offset),expectedRevision:revision===null?null:Number(revision),expectedSalesRevision:salesRevision===null?null:Number(salesRevision),history:dossier[2]!=='pdf',exportAll:dossier[2]==='export'});
    if(dossier[2]==='dossier')return json(out);
    let bytes;if(dossier[2]==='pdf'){try{bytes=renderPilotReportPdf(out.report).bytes;}catch(e){if(e.code==='dossier_pdf')fail(422,'This saved text cannot be rendered as PDF: '+e.message+' Download the internal JSON to preserve the original text.');throw e;}}
    return new Response(dossier[2]==='pdf'?bytes:JSON.stringify(out,null,2),{headers:{'Content-Type':dossier[2]==='pdf'?'application/pdf':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="FORGE-pilot-'+dossier[1]+(dossier[2]==='pdf'?'.pdf':'.json')+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
   }
   const history=/^forge\/blueprints\/([a-f0-9-]{36})$/.exec(suffix);if(history){const row=await one('SELECT * FROM forge_blueprints WHERE owner_id=? AND business_id=? AND id=?',owner,record.id,history[1]);if(!row)fail(404,'Blueprint not found in this project.');return json({...row,data:JSON.parse(row.data_json),data_json:undefined});}fail(404,'FORGE route not found.');
  }
  if(request.method!=='POST')fail(405,'FORGE action not supported.');const b=await input(request),base=['requestId','expectedRevision'];
  if(suffix==='forge/blueprint'){
   fields(b,[...base,'data']);const data=blueprintData(b.data);
   return change(owner,record,b,'blueprint',actor,async(guard,args,at)=>{if(data.candidateId!==null){const saved=await all('SELECT ideas_json FROM stage_outputs WHERE owner_id=? AND business_id=?',owner,record.id);if(!saved.some(o=>JSON.parse(o.ideas_json).some(i=>i.id===data.candidateId)))fail(404,'The blueprint candidate is not in this project.');}const prior=await latest(owner,record.id),id=randomUUID(),version=(prior?.version||0)+1;if(version>200)fail(422,'Blueprint history is full. Existing versions remain readable.');return {queries:[st(`INSERT INTO forge_blueprints(id,owner_id,business_id,version,data_json,actor_id,created_at) SELECT ?,?,?,?,?,?,? WHERE ${guard}`,id,owner,record.id,version,JSON.stringify(data),actor,at,...args)],result:{id,version},saved:{data}};});
  }
  if(suffix==='forge/partners'){
   fields(b,[...base,'name','company','email']);const name=text(b.name,'partner name',2,160),company=text(b.company,'partner company',2,160),email=text(b.email,'partner email',3,254);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Enter a valid partner email.');
   return change(owner,record,b,'partner',actor,async(guard,args,at)=>{const id=randomUUID();return {queries:[st(`INSERT INTO forge_partners(id,owner_id,business_id,name,company,email,actor_id,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,id,owner,record.id,name,company,email,actor,at,...args)],result:{id},saved:{name,company,email}};});
  }
  if(suffix==='forge/pilots'){
   fields(b,[...base,'buyerCompany','buyerName','buyerEmail','candidateId','partnerId','startOn','criteriaAgreed','agreementReference']);const buyerCompany=text(b.buyerCompany,'buyer company',2,160),buyerName=text(b.buyerName,'buyer contact',2,120),buyerEmail=text(b.buyerEmail,'buyer email',3,254);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)||b.criteriaAgreed!==true)fail(400,'Record a business email and agreement to the measurable pilot criteria.');
   const startOn=date(b.startOn,'planned pilot start'),agreementReference=text(b.agreementReference,'criteria agreement reference',10,1000);
   return change(owner,record,b,'pilot_created',actor,async(guard,args,at)=>{const blueprint=await latest(owner,record.id);if(blueprint?.data.candidateId!==null&&blueprint?.data.candidateId!==undefined&&blueprint.data.candidateId!==b.candidateId)fail(409,'This model evidence belongs to a different candidate. Register the selected candidate’s model explicitly.');if(!modelReadiness(blueprint?.data))fail(422,'Record the proprietary model artifact, ownership/data rights and evaluation evidence before selling a pilot.');
    const outputs=await all('SELECT ideas_json FROM stage_outputs WHERE owner_id=? AND business_id=?',owner,record.id);if(!Number.isInteger(b.candidateId)||!outputs.some(o=>JSON.parse(o.ideas_json).some(i=>i.id===b.candidateId)))fail(404,'Choose a saved candidate from this project.');
    const partner=b.partnerId?await one('SELECT id,name,company,email FROM forge_partners WHERE id=? AND owner_id=? AND business_id=? AND active=1',b.partnerId,owner,record.id):null;if(b.partnerId&&!partner)fail(404,'Choose an active referral partner from this project.');
    const id=randomUUID(),data={...terms(blueprint.data.venture,startOn),buyerCompany,buyerName,buyerEmail,candidateId:b.candidateId,partner,agreementReference,modelEvidence:blueprint.data.modelEvidence};
    return {queries:[st(`INSERT INTO forge_pilots(id,owner_id,business_id,blueprint_id,status,data_json,actor_id,created_at,updated_at) SELECT ?,?,?,?,'draft',?,?,?,? WHERE ${guard}`,id,owner,record.id,blueprint.id,JSON.stringify(data),actor,at,at,...args)],result:{pilotId:id},saved:{status:'draft',data}};
   });
  }
  const withdrawal=/^forge\/pilots\/([a-f0-9-]{36})\/renewal-offer-withdraw$/.exec(suffix);
  if(withdrawal){
   fields(b,[...base,'quoteId','expectedSalesRevision','reason','reviewed']);if(b.reviewed!==true||typeof b.quoteId!=='string'||!Number.isSafeInteger(b.expectedSalesRevision)||b.expectedSalesRevision<0)fail(400,'Review the exact unaccepted renewal quote and current Sales revision before withdrawal.');
   const reason=text(b.reason,'reason for withdrawing the renewal draft',10,1500);
   return change(owner,record,b,'renewal-offer-withdraw',actor,async(guard,args,at)=>{
    const p=await getPilot(owner,record.id,withdrawal[1]),entry=p.data.renewalOffers?.find(o=>o.quoteId===b.quoteId);if(!entry||p.status!=='closed')fail(404,'Renewal draft not found in this pilot.');
    const a=await annualOffers.read(owner,record.id,{...p.data,annualQuoteId:entry.quoteId,annualOpportunityId:entry.opportunityId,annualTier:entry.tierId});
    if(!a?.available||a.quoteStatus!=='draft'||a.receivedCents!==0||a.workspaceRevision!==b.expectedSalesRevision)fail(409,'Withdraw only the current unaccepted renewal draft without recorded receipts. Reload the exact quote first.');
    const data=structuredClone(p.data);data.renewalOffers.find(o=>o.quoteId===b.quoteId).withdrawal={reason,recordedAt:at,actorId:actor};
    return {queries:[st(`UPDATE sales_workspaces SET revision=revision+1,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,at,owner,record.id,a.workspaceId,...args),st(`UPDATE sales_quotes SET status='cancelled',updated_at=? WHERE id=? AND workspace_id=? AND status='draft' AND ${guard}`,at,a.quoteId,a.workspaceId,...args),st(`UPDATE sales_opportunities SET stage='lost',lost_reason=?,follow_up='',updated_at=? WHERE workspace_id=? AND id=? AND stage!='won' AND ${guard}`,reason,at,a.workspaceId,entry.opportunityId,...args),st(`INSERT INTO sales_activities(id,workspace_id,opportunity_id,event,details_json,created_at) SELECT ?,?,?,'renewal_draft_withdrawn',?,? WHERE ${guard}`,randomUUID(),a.workspaceId,entry.opportunityId,JSON.stringify({quoteId:a.quoteId,reason}),at,...args),st(`UPDATE forge_pilots SET data_json=?,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,JSON.stringify(data),at,owner,record.id,p.id,...args)],precondition:{sql:"EXISTS(SELECT 1 FROM sales_workspaces w JOIN sales_quotes q ON q.workspace_id=w.id WHERE w.owner_id=? AND w.business_id=? AND w.id=? AND w.revision=? AND q.id=? AND q.status='draft')",args:[owner,record.id,a.workspaceId,a.workspaceRevision,a.quoteId]},result:{pilotId:p.id,status:p.status,quoteId:a.quoteId},saved:{status:p.status,data}};
   });
  }
  const renewalAction=/^forge\/pilots\/([a-f0-9-]{36})\/renewal-offer$/.exec(suffix);
  if(renewalAction){
   fields(b,[...base,'expectedSalesRevision','expectedTermVersion','startsOn','endsOn','tierId','reviewed']);
   if(b.reviewed!==true||!Number.isSafeInteger(b.expectedSalesRevision)||b.expectedSalesRevision<0||!Number.isSafeInteger(b.expectedTermVersion)||b.expectedTermVersion<1)fail(400,'Review the displayed source agreement, proposed annual period and tier before creating a renewal offer.');
   return change(owner,record,b,'renewal-offer',actor,async(guard,args,at)=>{
    const p=await getPilot(owner,record.id,renewalAction[1]),context=await renewalEditor(owner,record,p.id),term=p.data.annualTerm;
    if(!context.canCreate||context.sourceAnnualOffer.workspaceRevision!==b.expectedSalesRevision||term?.version!==b.expectedTermVersion)fail(409,context.blocker||'The source agreement or Sales records changed. Reload renewal offers.');
    const startsOn=date(b.startsOn,'proposed renewal start'),endsOn=date(b.endsOn,'proposed renewal end'),days=(Date.parse(endsOn)-Date.parse(startsOn))/86400000+1;
    if(startsOn<=term.endsOn||![365,366].includes(days))fail(400,'The proposed annual renewal must start after the recorded period and cover 365 or 366 inclusive days.');
    const period={startsOn,endsOn,sourceTermVersion:term.version},offer=await issueQuote(owner,record,p,'renewal',b.tierId,guard,args,at,period),data=structuredClone(p.data),entry={quoteId:offer.quoteId,opportunityId:offer.opportunityId,workspaceId:offer.workspaceId,tierId:b.tierId,...period,sourceQuoteId:term.quoteId,sourceStartsOn:term.startsOn,sourceEndsOn:term.endsOn,createdAt:at,actorId:actor};
    data.renewalOffers=[...(data.renewalOffers||[]),entry];
    const revisions=[context.sourceAnnualOffer,...context.offers.map(o=>o.annualOffer)],unique=[...new Map(revisions.map(a=>[a.workspaceId,a])).values()],precondition={sql:offer.precondition.sql+unique.map(()=> ' AND EXISTS(SELECT 1 FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=? AND revision=?)').join(''),args:[...offer.precondition.args,...unique.flatMap(a=>[owner,record.id,a.workspaceId,a.workspaceRevision])]};
    return {queries:[...offer.queries,st(`UPDATE forge_pilots SET data_json=?,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,JSON.stringify(data),at,owner,record.id,p.id,...args)],precondition,result:{pilotId:p.id,status:p.status,quoteId:offer.quoteId,workspaceId:offer.workspaceId},saved:{status:p.status,data}};
   });
  }
  const termAction=/^forge\/pilots\/([a-f0-9-]{36})\/(term-save|renewal-review)$/.exec(suffix);
  if(termAction){
   const kind=termAction[2];fields(b,[...base,'expectedSalesRevision','reviewed',...(kind==='term-save'?['startsOn','endsOn','reviewOn','agreementReference','reason']:['reviewedOn','decision','evidence','nextReviewOn'])]);
   if(!Number.isSafeInteger(b.expectedSalesRevision)||b.expectedSalesRevision<0||b.reviewed!==true)fail(400,'Review the displayed annual agreement and Sales context before saving.');
   return change(owner,record,b,kind,actor,async(guard,args,at)=>{
    const p=await getPilot(owner,record.id,termAction[1]),annual=await annualOffers.read(owner,record.id,p.data),state=annualTermState(p,annual,!!record.archivedAt,today());
    if(!state.canEdit||annual.workspaceRevision!==b.expectedSalesRevision)fail(409,'Record customer handover and reload the accepted annual offer before changing agreement dates or renewal reviews.');
    const data=structuredClone(p.data),prior=data.annualTerm;
    if(kind==='term-save'){
     const startsOn=date(b.startsOn,'agreed annual start'),endsOn=date(b.endsOn,'agreed annual end'),reviewOn=date(b.reviewOn,'renewal review date'),days=(Date.parse(endsOn)-Date.parse(startsOn))/86400000+1;
     if(![365,366].includes(days)||reviewOn<startsOn||reviewOn>endsOn)fail(400,'Record a 365 or 366 day inclusive annual period and a renewal review date within it.');
     const reason=prior?text(b.reason,'reason for correcting the recorded term',10,1500):text(b.reason??'','term note',0,1500);
     data.annualTerm={version:(prior?.version||0)+1,quoteId:annual.quoteId,startsOn,endsOn,reviewOn,agreementReference:text(b.agreementReference,'annual agreement reference',10,1500),reason,recordedAt:at,actorId:actor};
    }else{
     if(!prior||state.quoteChanged)fail(409,'Record the annual agreement dates for this exact quote before reviewing renewal.');
     const reviewedOn=date(b.reviewedOn,'actual renewal discussion date');if(reviewedOn>today()||reviewedOn<prior.startsOn||prior.renewalReview&&reviewedOn<prior.renewalReview.reviewedOn)fail(400,'Record a discussion within or after the annual period, no earlier than the last review and no later than today.');
     if(!['follow_up','not_renewing'].includes(b.decision))fail(400,'Choose a follow-up discussion or an owner-recorded customer non-renewal decision.');
     let nextReviewOn='';if(b.decision==='follow_up'){nextReviewOn=date(b.nextReviewOn,'next renewal discussion date');if(nextReviewOn<=reviewedOn)fail(400,'Plan the next discussion after this actual review date.');}else if(b.nextReviewOn!==undefined&&b.nextReviewOn!=='')fail(400,'A recorded non-renewal decision has no next reminder date.');
     data.annualTerm={...prior,renewalReview:{reviewedOn,decision:b.decision,evidence:text(b.evidence,'customer renewal discussion evidence',10,1500),nextReviewOn,recordedAt:at,actorId:actor}};
    }
    return {queries:[st(`UPDATE forge_pilots SET data_json=?,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,JSON.stringify(data),at,owner,record.id,p.id,...args)],precondition:{sql:'EXISTS(SELECT 1 FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=? AND revision=?)',args:[owner,record.id,annual.workspaceId,annual.workspaceRevision]},result:{pilotId:p.id,status:p.status},saved:{status:p.status,data}};
   });
  }
  const successAction=/^forge\/pilots\/([a-f0-9-]{36})\/(success-schedule|success-review|success-pause)$/.exec(suffix);
  if(successAction){
   const kind=successAction[2];fields(b,[...base,'expectedSalesRevision',...(kind==='success-schedule'?['nextReviewOn','notes']:kind==='success-pause'?['reason']:['reviewedOn','health','outcome','evidence','nextAction','nextReviewOn','reviewed'])]);
   if(!Number.isSafeInteger(b.expectedSalesRevision)||b.expectedSalesRevision<0)fail(400,'Use the displayed annual Sales revision.');
   return change(owner,record,b,kind,actor,async(guard,args,at)=>{
    const p=await getPilot(owner,record.id,successAction[1]),annual=await annualOffers.read(owner,record.id,p.data),state=customerSuccessState(p,annual,!!record.archivedAt);
    if(!state.canEdit||annual.workspaceRevision!==b.expectedSalesRevision)fail(409,'Record customer handover and reload the current pilot and annual Sales context before changing success reviews.');
    const data=structuredClone(p.data),saved=data.customerSuccess||{reviewCount:0};
    if(kind==='success-pause'){
     if(saved.paused)fail(409,'Customer success reviews are already paused. Plan the next review to resume.');
     data.customerSuccess={...saved,paused:true,pauseReason:text(b.reason,'reason for pausing reviews',10,1500),savedAt:at,actorId:actor};
    }else{
     const nextReviewOn=date(b.nextReviewOn,'next customer review date');if(nextReviewOn<state.handover.handedOverOn)fail(400,'The next review cannot precede recorded customer handover.');
     if(kind==='success-schedule'){if(saved.lastReview&&nextReviewOn<=saved.lastReview.reviewedOn)fail(400,'Schedule the next review after the last completed review.');data.customerSuccess={...saved,paused:false,nextReviewOn,notes:text(b.notes,'review plan',10,1500),savedAt:at,actorId:actor};}
     else{
      if(b.reviewed!==true||!CUSTOMER_HEALTH.includes(b.health))fail(400,'Review the customer evidence and choose a supported health status.');
      const reviewedOn=date(b.reviewedOn,'actual customer review date');if(reviewedOn>today()||reviewedOn<state.handover.handedOverOn||saved.lastReview&&reviewedOn<saved.lastReview.reviewedOn)fail(400,'Record a review after handover, no earlier than the last recorded review and no later than today.');
      if(nextReviewOn<=reviewedOn)fail(400,'The next review must follow this actual review date.');if(saved.reviewCount>=200)fail(422,'Customer review history is full. Existing records remain readable.');
      data.customerSuccess={...saved,paused:false,nextReviewOn,reviewCount:(saved.reviewCount||0)+1,lastReview:{reviewedOn,health:b.health,outcome:text(b.outcome,'observed customer outcome',10,1500),evidence:text(b.evidence,'review evidence',10,1500),nextAction:text(b.nextAction,'next customer action',10,1500),recordedAt:at,actorId:actor},savedAt:at,actorId:actor};
     }
    }
    return {queries:[st(`UPDATE forge_pilots SET data_json=?,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,JSON.stringify(data),at,owner,record.id,p.id,...args)],precondition:{sql:'EXISTS(SELECT 1 FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=? AND revision=?)',args:[owner,record.id,annual.workspaceId,annual.workspaceRevision]},result:{pilotId:p.id,status:p.status},saved:{status:p.status,data}};
   });
  }
  const onboardingAction=/^forge\/pilots\/([a-f0-9-]{36})\/(onboarding-save|onboarding-handover|onboarding-reopen)$/.exec(suffix);
  if(onboardingAction){
   const kind=onboardingAction[2];fields(b,[...base,'expectedSalesRevision',...(kind==='onboarding-save'?['items']:kind==='onboarding-handover'?['handedOverOn','reviewed']:['reason'])]);
   if(!Number.isSafeInteger(b.expectedSalesRevision)||b.expectedSalesRevision<0)fail(400,'Use the displayed annual Sales revision.');
   return change(owner,record,b,kind,actor,async(guard,args,at)=>{
    const p=await getPilot(owner,record.id,onboardingAction[1]),annual=await annualOffers.read(owner,record.id,p.data),state=onboardingState(p,annual,!!record.archivedAt);
    if(!annual?.available||annual.workspaceRevision!==b.expectedSalesRevision||p.status!=='closed')fail(409,'The annual quote is unavailable or changed. Reload onboarding before saving.');
    const data=structuredClone(p.data);
    if(kind==='onboarding-save'){
     if(!state.canEdit)fail(409,'Reopen the recorded handover with a reason before editing its checklist.');
     data.annualOnboarding={items:onboardingItems(b.items),savedAt:at,actorId:actor};
    }else if(kind==='onboarding-handover'){
     if(!state.canHandover||b.reviewed!==true)fail(409,'Review all five completed steps and the accepted, fully recorded annual payment at the frozen tier price before recording handover.');
     const handedOverOn=date(b.handedOverOn,'actual customer handover date');if(handedOverOn>today())fail(400,'An actual customer handover cannot be in the future.');
     data.annualOnboarding={...data.annualOnboarding,handover:{handedOverOn,recordedAt:at,actorId:actor,quoteId:annual.quoteId,totalCents:annual.totalCents,salesRevision:annual.workspaceRevision}};
    }else{
     if(!state.canReopen)fail(409,'There is no recorded handover to reopen.');
     const reason=text(b.reason,'reason for reopening onboarding',10,1500);data.annualOnboarding={...data.annualOnboarding,handover:null,reopened:{reason,recordedAt:at,actorId:actor},savedAt:at,actorId:actor};
    }
    return {queries:[st(`UPDATE forge_pilots SET data_json=?,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,JSON.stringify(data),at,owner,record.id,p.id,...args)],precondition:{sql:'EXISTS(SELECT 1 FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=? AND revision=?)',args:[owner,record.id,annual.workspaceId,annual.workspaceRevision]},result:{pilotId:p.id,status:p.status},saved:{status:p.status,data}};
   });
  }
  const action=/^forge\/pilots\/([a-f0-9-]{36})\/(offer|cancel|payment|start|assess|assessment-draft|assessment-draft-discard|claim|refund|close|commission|annual)$/.exec(suffix);if(!action)fail(404,'FORGE action not found.');
  fields(b,[...base,'reference','startedOn','results','notes','tierId','draftVersion','reviewed','contextReviewed']);
  return change(owner,record,b,action[2],actor,async(guard,args,at)=>{
   const p=await getPilot(owner,record.id,action[1]),data=structuredClone(p.data),queries=[];let status=p.status,precondition;
   const reference=()=>text(b.reference,'ledger / agreement reference',5,1000);
   if(action[2]==='offer'){
    if(status!=='draft')fail(409,'This pilot already has an offer.');const offer=await issueQuote(owner,record,p,'pilot',null,guard,args,at);queries.push(...offer.queries);precondition=offer.precondition;Object.assign(data,{quoteId:offer.quoteId,opportunityId:offer.opportunityId,workspaceId:offer.workspaceId});status='offered';
   }else if(action[2]==='cancel'){
    if(!['draft','offered'].includes(status)||data.payment)fail(409,'Only an unpaid pilot draft or offer can be closed without a sale. Paid pilots use the guarantee/refund workflow.');const reason=text(b.notes,'reason for closing without a sale',10,2000);data.cancellation={reason,recordedAt:at,actorId:actor};status='cancelled';if(data.quoteId)queries.push(st(`UPDATE sales_quotes SET status='cancelled',updated_at=? WHERE id=? AND workspace_id=? AND status='draft' AND ${guard}`,at,data.quoteId,data.workspaceId,...args));if(data.opportunityId)queries.push(st(`UPDATE sales_opportunities SET stage='lost',lost_reason=?,updated_at=? WHERE id=? AND workspace_id=? AND ${guard}`,reason,at,data.opportunityId,data.workspaceId,...args));
   }else if(action[2]==='payment'){
    if(status!=='offered')fail(409,'Issue the reviewed pilot offer before recording its full payment.');const ref=reference(),q=await one("SELECT q.*,w.revision AS workspace_revision FROM sales_quotes q JOIN sales_workspaces w ON w.id=q.workspace_id WHERE q.id=? AND w.owner_id=? AND w.business_id=? AND q.status='draft' AND "+ACTIVE_SALES_SQL.replace(/^status=/,'w.status=').replaceAll('sales_workspaces.','w.'),data.quoteId,owner,record.id);if(!q||q.total_cents!==data.grossCents)fail(409,'The original pilot quote changed or is no longer a current draft.');
    const count=await one('SELECT id FROM sales_receipts WHERE workspace_id=? AND quote_id=? AND status=\'recorded\'',data.workspaceId,data.quoteId);if(count)fail(409,'A receipt is already recorded for this quote. Reconcile the existing ledger first.');
    queries.push(st(`UPDATE sales_workspaces SET revision=revision+1,updated_at=? WHERE id=? AND revision=? AND ${guard}`,at,data.workspaceId,q.workspace_revision,...args),st(`UPDATE sales_quotes SET status='accepted',accepted_at=?,updated_at=? WHERE id=? AND status='draft' AND ${guard}`,at,at,data.quoteId,...args),st(`INSERT INTO sales_receipts(id,workspace_id,quote_id,reference,amount_cents,received_on,notes,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,randomUUID(),data.workspaceId,data.quoteId,ref,data.grossCents,today(),'Owner-recorded full paid pilot; guarantee remains open.',at,...args));data.payment={amountCents:data.grossCents,reference:ref,recordedAt:at,source:'owner_recorded'};status='paid';
    precondition={sql:"EXISTS(SELECT 1 FROM sales_quotes q JOIN sales_workspaces w ON w.id=q.workspace_id WHERE q.id=? AND q.status='draft' AND q.total_cents=? AND w.revision=? AND "+ACTIVE_SALES_SQL.replace(/^status=/,'w.status=').replaceAll('sales_workspaces.','w.')+')',args:[data.quoteId,data.grossCents,q.workspace_revision]};
   }else if(action[2]==='start'){
    if(status!=='paid')fail(409,'Record full pilot payment before starting delivery.');const startedOn=date(b.startedOn,'actual pilot start');if(startedOn>today())fail(400,'An actual start cannot be in the future.');if(startedOn!==data.startOn)fail(409,'The start date is part of the agreed pilot contract. Create newly agreed terms rather than silently moving the guarantee deadline.');data.startedOn=startedOn;data.endsOn=addDays(startedOn,data.durationDays);data.assessmentDeadline=addDays(data.endsOn,data.assessmentWindowDays);status='active';
   }else if(action[2]==='assessment-draft'){
    if(!['active','claim_open'].includes(status))fail(409,'Assessment drafts are editable only during delivery or review of an open claim.');
    if(!Array.isArray(b.results)||b.results.length!==data.criteria.length)fail(400,'Include one draft entry for every frozen criterion.');
    const results=b.results.map(r=>{fields(r,['met','evidence']);if(r.met!==null&&typeof r.met!=='boolean')fail(400,'Choose met, not met or not assessed for each draft criterion.');return {met:r.met,evidence:text(r.evidence,'draft evidence',0,1500)};});
    if(b.contextReviewed!==undefined&&typeof b.contextReviewed!=='boolean')fail(400,'Record whether the changed claim context was reviewed.');
    const changedContext=data.assessmentDraft&&hash(data.assessmentDraft.context||{})!==hash(assessmentContext(p)),context=changedContext&&b.contextReviewed!==true?data.assessmentDraft.context:assessmentContext(p);
    data.assessmentDraftVersion=(data.assessmentDraftVersion||0)+1;data.assessmentDraft={version:data.assessmentDraftVersion,results,context,savedAt:at,actorId:actor};
   }else if(action[2]==='assessment-draft-discard'){
    if(!['active','claim_open'].includes(status)||!data.assessmentDraft)fail(409,'There is no editable assessment draft to discard.');delete data.assessmentDraft;
   }else if(action[2]==='assess'){
    if(!['active','claim_open'].includes(status)||!data.endsOn||today()<data.endsOn)fail(409,'Assess the pilot after its agreed delivery duration.');if(!Array.isArray(b.results)||b.results.length!==data.criteria.length)fail(400,'Assess every agreed success criterion.');
    if(b.draftVersion!==undefined){if(!Number.isSafeInteger(b.draftVersion)||b.draftVersion<0||b.draftVersion!==(data.assessmentDraft?.version||0)||b.reviewed!==true)fail(409,'Review the current assessment draft before finalizing.');if(data.assessmentDraft&&hash(data.assessmentDraft.context||{})!==hash(assessmentContext(p))&&b.contextReviewed!==true)fail(409,'A new claim or assessment changed this draft context. Review it explicitly before finalizing.');}
    const results=b.results.map((r,i)=>{fields(r,['met','evidence']);if(typeof r.met!=='boolean')fail(400,'Record whether each criterion was met.');return {criterion:data.criteria[i],met:r.met,evidence:text(r.evidence,'assessment evidence',10,1500)};});data.assessment={results,assessedAt:at,actorId:actor};delete data.assessmentDraft;if(data.claim&&results.every(r=>r.met)){data.resolvedClaims=[...(data.resolvedClaims||[]),{...data.claim,resolvedAt:at,resolution:'All agreed criteria met',assessment:data.assessment}];delete data.claim;}status=results.every(r=>r.met)?'passed':'refund_due';
   }else if(action[2]==='claim'){
    if(!['paid','active','passed'].includes(status)||today()>data.assessmentDeadline)fail(409,'Record guarantee claims while the pilot guarantee is open.');data.claim={reference:reference(),notes:text(b.notes,'claim and unmet criteria',10,2000),recordedAt:at};status='claim_open';
   }else if(action[2]==='refund'){
    if(!['refund_due','claim_open'].includes(status))fail(409,'A refund requires an unmet criterion or recorded guarantee claim.');data.refund={amountCents:data.grossCents,reference:reference(),recordedAt:at,source:'owner_recorded'};status='refunded';
   }else if(action[2]==='close'){
    if(status!=='passed'||today()<=data.assessmentDeadline||data.claim||data.refund)fail(409,'Close only a successful pilot after its assessment/claim deadline, without an unresolved claim or refund.');data.closedAt=at;status='closed';if(data.opportunityId)queries.push(st(`UPDATE sales_opportunities SET stage='won',follow_up='',updated_at=? WHERE id=? AND workspace_id=? AND ${guard}`,at,data.opportunityId,data.workspaceId,...args));
   }else if(action[2]==='commission'){
    const commission=pilotCommission(p);if(!commission.eligible||commission.paid)fail(409,'Commission requires a fully paid, successful closed pilot and can be recorded once.');data.commissionPayment={amountCents:commission.amountCents,reference:reference(),recordedAt:at,source:'owner_recorded'};
   }else if(action[2]==='annual'){
    if(status!=='closed'||data.refund||data.annualQuoteId)fail(409,'Create one annual subscription offer after a successful guarantee-closed pilot.');const offer=await issueQuote(owner,record,p,'annual',b.tierId,guard,args,at);queries.push(...offer.queries);precondition=offer.precondition;data.annualQuoteId=offer.quoteId;data.annualOpportunityId=offer.opportunityId;data.annualTier=b.tierId;
   }
   queries.push(st(`UPDATE forge_pilots SET status=?,data_json=?,updated_at=? WHERE owner_id=? AND business_id=? AND id=? AND ${guard}`,status,JSON.stringify(data),at,owner,record.id,p.id,...args));return {queries,precondition,result:{pilotId:p.id,status},saved:{status,data}};
  });
 }
 async function enrichBusiness(record,owner){if(record.params.forgePolicyVersion!==1)return record;const blueprint=await latest(owner,record.id),pilots=(await all('SELECT status,data_json FROM forge_pilots WHERE owner_id=? AND business_id=?',owner,record.id)).map(p=>({status:p.status,data:JSON.parse(p.data_json)}));return {...record,forgeSummary:{modelReady:modelReadiness(blueprint?.data),modelStatus:blueprint?.data.modelEvidence.status||'not_registered',blueprintVersion:blueprint?.version||0,pilots:pilots.length,refundsDue:pilots.filter(p=>p.status==='refund_due').length,claimsOpen:pilots.filter(p=>p.status==='claim_open').length,assessmentsDue:pilots.filter(p=>p.status==='active'&&p.data.endsOn<=today()).length,guaranteesToClose:pilots.filter(p=>p.status==='passed'&&p.data.assessmentDeadline<today()).length,recordedGrossCents:pilots.reduce((n,p)=>n+(p.data.payment?.amountCents||0),0),recordedRefundCents:pilots.reduce((n,p)=>n+(p.data.refund?.amountCents||0),0),source:'owner_recorded'}};}
 return {handle,context,latest,enrichBusiness};
}
