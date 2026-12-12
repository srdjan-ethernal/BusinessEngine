import {randomUUID} from 'node:crypto';
import {ACTIVE_SALES_SQL} from './sales-state.mjs';
const stages=['new','qualified','proposal','negotiation','won','lost'];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const fail=(message,status=422)=>{throw Object.assign(new Error(message),{status});};
const text=(value,label,max=200,required=false)=>{if(value===undefined||value===null)value='';if(typeof value!=='string'||value.length>max||required&&!value.trim())fail('Enter a valid '+label+'.');return value.trim();};
const cents=(value,label='amount',positive=false)=>{if(!Number.isSafeInteger(value)||value<(positive?1:0)||value>10000000000)fail('Enter a valid '+label+' in EUR cents.');return value;};
const date=(value,label)=>{const s=text(value,label,10);if(s&&(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s))fail('Enter a valid '+label+'.');return s;};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'EUR'}).format(value/100);

export function createSalesService({db,now=Date.now,automation=null,delivery=null}={}){
 const st=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>st(sql,...args).first(),all=async(sql,...args)=>(await st(sql,...args).all()).results;
 async function owned(owner,business){const row=await one('SELECT * FROM businesses WHERE owner_id=? AND id=?',owner,business);if(!row)fail('Project not found.',404);return row;}
 async function source(owner,business){
  const row=await one("SELECT o.*,j.token,m.metadata_json FROM stage_outputs o JOIN jobs j ON j.owner_id=o.owner_id AND j.business_id=o.business_id AND j.stage=3 AND j.status='complete' JOIN stage_metadata m ON m.owner_id=o.owner_id AND m.business_id=o.business_id AND m.stage=3 WHERE o.owner_id=? AND o.business_id=? AND o.stage=3",owner,business);
  if(!row)return null;const meta=JSON.parse(row.metadata_json),real=['openai','gemini','munito'].includes(row.provider);
  if(!(real&&meta.marketingValidated||row.provider==='uploaded'&&meta.provided))return null;
  const ids=JSON.parse(row.selected_ids_json),ideas=JSON.parse(row.ideas_json);if(!ids.length||ids.some(id=>!ideas.some(idea=>idea.id===id)))return null;
  return {...row,meta,ideas,ids};
 }
 const activeGuard=ACTIVE_SALES_SQL;
 async function workspace(owner,business,id){const row=await one('SELECT * FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=?',owner,business,id);if(!row)fail('Sales workspace not found.',404);return row;}
 async function writable(w,body){if(body.expectedRevision!==w.revision)fail('Sales data changed. Refresh before saving.',409);if(!await one('SELECT id FROM sales_workspaces WHERE id=? AND '+activeGuard,w.id))fail('This Sales workspace belongs to earlier project inputs. Open a new workspace to continue; its history remains available.',409);}
 function event(w,mutation,kind,details={},opportunity=null){return st("INSERT INTO sales_activities(id,workspace_id,opportunity_id,event,details_json,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND mutation_token=?)",randomUUID(),w.id,opportunity,kind,JSON.stringify(details),now(),w.id,mutation);}
 async function mutate(w,body,kind,makeQueries,details={},opportunity=null){
  await writable(w,body);const mutation=randomUUID(),guard='EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND mutation_token=?)',args=[w.id,mutation];
  const result=await db.batch([st('UPDATE sales_workspaces SET revision=revision+1,mutation_token=?,updated_at=? WHERE id=? AND revision=? AND '+activeGuard,mutation,now(),w.id,w.revision),...makeQueries(guard,args),event(w,mutation,kind,details,opportunity)]);if(!result[0].meta?.changes)fail('Sales data changed. Refresh before saving.',409);
 }
 async function candidateWebsites(w,current){
  const candidates=JSON.parse(w.candidates_json);if(!current)return candidates;
  const row=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',w.owner_id,w.business_id),website=row?JSON.parse(row.record_json).params.website:null;
  return website?candidates.map(candidate=>({...candidate,website})):candidates;
 }
 async function snapshot(owner,business,id){
  const history=await all('SELECT id,status,revision,created_at,finalized_at FROM sales_workspaces WHERE owner_id=? AND business_id=? ORDER BY created_at DESC,id',owner,business),upstream=await source(owner,business),selected=id?history.find(w=>w.id===id):history.find(w=>w.status==='active')||history[0];
  if(id&&!selected)fail('Sales workspace not found.',404);
  const base={enabled:true,eligible:!!upstream,reason:upstream?'':'Finish real Marketing or start from Sales with the required documents and website.',history};if(!selected)return {...base,workspace:null};
  const w=await workspace(owner,business,selected.id),opportunities=await all('SELECT * FROM sales_opportunities WHERE workspace_id=? ORDER BY created_at DESC,id',w.id),quotes=(await all('SELECT * FROM sales_quotes WHERE workspace_id=? ORDER BY created_at DESC,id',w.id)).map(q=>({...q,items:JSON.parse(q.items_json),items_json:undefined})),receipts=await all('SELECT * FROM sales_receipts WHERE workspace_id=? ORDER BY created_at DESC,id',w.id);
  const summary=metrics(opportunities,quotes,receipts),current=!!await one('SELECT id FROM sales_workspaces WHERE id=? AND '+activeGuard,w.id);
  return {...base,workspace:{id:w.id,revision:w.revision,status:w.status,readOnly:!current,finalizedAt:w.finalized_at,createdAt:w.created_at,candidates:await candidateWebsites(w,current),opportunities,quotes,receipts,summary,...(automation?await automation.snapshot(w):{}),...(delivery?await delivery.snapshot(w):{}),activities:(await all('SELECT * FROM sales_activities WHERE workspace_id=? ORDER BY created_at DESC,rowid DESC LIMIT 200',w.id)).map(e=>({...e,details:JSON.parse(e.details_json),details_json:undefined}))}};
 }
 function metrics(opportunities,quotes,receipts){const accepted=quotes.filter(q=>q.status==='accepted');return {opportunities:opportunities.length,openDeals:opportunities.filter(o=>!['won','lost'].includes(o.stage)).length,wonDeals:opportunities.filter(o=>o.stage==='won').length,lostDeals:opportunities.filter(o=>o.stage==='lost').length,openPipelineCents:opportunities.filter(o=>!['won','lost'].includes(o.stage)).reduce((n,o)=>n+o.estimated_cents,0),acceptedValueCents:accepted.reduce((n,q)=>n+q.total_cents,0),receivedCents:receipts.filter(r=>r.status==='recorded').reduce((n,r)=>n+r.amount_cents,0)};}
 async function start(owner,business,body,row){
  const src=await source(owner,business);if(!src)fail('Finish real Marketing or provide the required Sales starting inputs first.');
  const existing=await one('SELECT * FROM sales_workspaces WHERE owner_id=? AND business_id=? AND '+activeGuard,owner,business);if(existing)return json(await snapshot(owner,business,existing.id));
  if(body.expectedProjectRevision!==row.revision)fail('The project changed. Refresh before opening Sales.',409);
  const id=randomUUID(),mutation=randomUUID(),record=JSON.parse(row.record_json),timestamp=now(),candidates=[];
  for(const candidateId of src.ids){const idea=src.ideas.find(i=>i.id===candidateId),campaign=src.meta.marketingRunId?await one('SELECT c.id,c.catalogue_json,c.public_token,c.published_at,d.website_url FROM marketing_campaigns c LEFT JOIN campaign_domains d ON d.campaign_id=c.id WHERE c.owner_id=? AND c.business_id=? AND c.run_id=? AND c.idea_id=?',owner,business,src.meta.marketingRunId,candidateId):null;
   candidates.push({id:candidateId,name:idea.name||record.params.name,website:record.params.website||campaign?.website_url||idea.sourceWebsite||src.meta.sourceWebsite||(campaign?.published_at?'/sites/'+campaign.public_token+'/':''),campaignId:campaign?.id||null,catalogue:campaign?JSON.parse(campaign.catalogue_json):idea.gtm?.catalogue||[]});}
  const previous=await one('SELECT * FROM stage_outputs WHERE owner_id=? AND business_id=? AND stage=4',owner,business),guard='EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND mutation_token=?)',args=[owner,business,mutation];
  record.activeStep=4;record.created=true;record.meta={...record.meta,nextAction:'Qualify Sales opportunities, review quotes and record commercial outcomes.'};
  const result=await db.batch([
   st("UPDATE businesses SET record_json=?,revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=? AND mutation_token=? AND EXISTS(SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=3 AND token=? AND status='complete')",JSON.stringify(record),mutation,timestamp,owner,business,row.revision,row.mutation_token,owner,business,src.token),
   st(`UPDATE sales_workspaces SET status='archived',updated_at=? WHERE owner_id=? AND business_id=? AND status='active' AND ${guard}`,timestamp,owner,business,...args),
   st(`INSERT INTO sales_workspaces(id,owner_id,business_id,source_token,candidates_json,legacy_output_json,mutation_token,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`,id,owner,business,src.token,JSON.stringify(candidates),previous?JSON.stringify(previous):null,mutation,timestamp,timestamp,...args),
   st(`DELETE FROM idea_evaluations WHERE owner_id=? AND business_id=? AND stage=4 AND ${guard}`,owner,business,...args),
   st(`INSERT OR REPLACE INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) SELECT ?,?,4,'sales',?,?,'[]' WHERE ${guard}`,owner,business,new Date(timestamp).toISOString(),JSON.stringify(candidates.map(c=>({id:c.id,name:c.name,salesSource:'owner-recorded'}))),...args),
   st(`INSERT OR REPLACE INTO stage_metadata(owner_id,business_id,stage,metadata_json) SELECT ?,?,4,? WHERE ${guard}`,owner,business,JSON.stringify({salesWorkspaceId:id,salesPrepared:true,salesSource:'owner-recorded',agentCount:0}),...args),
   st(`UPDATE jobs SET status='paused',last_error=NULL,started_at=0,elapsed_ms=0,token=?,updated_at=? WHERE owner_id=? AND business_id=? AND stage=4 AND ${guard}`,randomUUID(),timestamp,owner,business,...args),
   st(`INSERT INTO sales_activities(id,workspace_id,event,details_json,created_at) SELECT ?,?,'workspace_opened',?,? WHERE ${guard}`,randomUUID(),id,JSON.stringify({candidates:candidates.length}),timestamp,...args)
  ]);if(!result[0].meta?.changes)fail('The project changed. Refresh before opening Sales.',409);if(automation)await automation.initialize(id);return json(await snapshot(owner,business,id),201);
 }
 async function opportunity(w,id){const row=await one('SELECT * FROM sales_opportunities WHERE workspace_id=? AND id=?',w.id,id);if(!row)fail('Sales opportunity not found.',404);return row;}
 async function quote(w,id){const row=await one('SELECT * FROM sales_quotes WHERE workspace_id=? AND id=?',w.id,id);if(!row)fail('Quotation not found.',404);return row;}
 function opportunityFields(body){const stage=body.stage||'new',email=text(body.email,'email',254);if(!stages.includes(stage)||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Check the Sales stage and contact email.');const lostReason=text(body.lostReason,'lost reason',1000);if(stage==='lost'&&!lostReason)fail('Record why the opportunity was lost.');return {name:text(body.name,'contact name',120,true),company:text(body.company,'company',160),email,stage,estimated:cents(body.estimatedCents??0,'estimated value'),followUp:date(body.followUp,'follow-up date'),expectedClose:date(body.expectedClose,'expected close date'),notes:text(body.notes,'notes',5000),lostReason};}
 async function writeOpportunity(w,body,id){
  const candidate=Number(body.candidateId);if(!JSON.parse(w.candidates_json).some(c=>c.id===candidate))fail('Choose one of the saved Sales candidates.');const fields=opportunityFields(body),accepted=id?await one("SELECT id FROM sales_quotes WHERE workspace_id=? AND opportunity_id=? AND status='accepted'",w.id,id):null;
  if(fields.stage==='won'&&!accepted)fail('Record an accepted quote before marking a deal won.');if(fields.stage!=='won'&&accepted)fail('This opportunity has an accepted quote. Keep that commercial record and add a note instead.');
  const key=id||randomUUID();if(id){const old=await opportunity(w,id);if(old.candidate_id!==candidate)fail('An opportunity keeps its original candidate.');}
  await mutate(w,body,id?'opportunity_updated':'opportunity_created',(guard,args)=>[id?st(`UPDATE sales_opportunities SET name=?,company=?,email=?,stage=?,estimated_cents=?,follow_up=?,expected_close=?,notes=?,lost_reason=?,updated_at=? WHERE workspace_id=? AND id=? AND ${guard}`,fields.name,fields.company,fields.email,fields.stage,fields.estimated,fields.followUp,fields.expectedClose,fields.notes,fields.lostReason,now(),w.id,key,...args):st(`INSERT INTO sales_opportunities(id,workspace_id,candidate_id,name,company,email,stage,estimated_cents,follow_up,expected_close,notes,lost_reason,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,key,w.id,candidate,fields.name,fields.company,fields.email,fields.stage,fields.estimated,fields.followUp,fields.expectedClose,fields.notes,fields.lostReason,now(),now(),...args)],{stage:fields.stage},key);
 }
 async function importLeads(w,body){
  const src=await source(w.owner_id,w.business_id);if(!src?.meta.marketingRunId)fail('This Sales entry has no generated Marketing enquiry source. Add contacts manually.');
  const candidates=JSON.parse(w.candidates_json),leads=await all('SELECT l.*,c.idea_id FROM marketing_leads l JOIN marketing_campaigns c ON c.id=l.campaign_id WHERE c.owner_id=? AND c.business_id=? AND c.run_id=? ORDER BY l.created_at',w.owner_id,w.business_id,src.meta.marketingRunId);
  const selected=leads.filter(lead=>candidates.some(c=>c.id===lead.idea_id));
  await mutate(w,body,'marketing_enquiries_imported',(guard,args)=>selected.map(lead=>st(`INSERT OR IGNORE INTO sales_opportunities(id,workspace_id,candidate_id,name,email,notes,source_lead_id,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`,randomUUID(),w.id,lead.idea_id,lead.name,lead.email,lead.message,lead.id,now(),now(),...args)),{available:selected.length});
 }
 function quoteFields(body){
  if(!Array.isArray(body.items)||!body.items.length||body.items.length>50)fail('Add 1–50 quote items.');
  const items=body.items.map(item=>{if(!item||typeof item!=='object'||Array.isArray(item))fail('Enter valid quote items.');if(!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100000)fail('Enter a whole positive quantity.');return {description:text(item.description,'item description',500,true),quantity:item.quantity,unitPriceCents:cents(item.unitPriceCents,'unit price',true)};}),total=items.reduce((n,item)=>n+item.quantity*item.unitPriceCents,0);cents(total,'quote total',true);
  return {items,total};
 }
 async function createQuote(w,body){
  const o=await opportunity(w,body.opportunityId);if(['lost','won'].includes(o.stage))fail('Prepare quotes for an open opportunity.');
  const {items,total}=quoteFields(body);
  const id=randomUUID(),count=(await one('SELECT COUNT(*) AS n FROM sales_quotes WHERE workspace_id=?',w.id)).n,reference='Q-'+w.id.slice(0,6).toUpperCase()+'-'+String(count+1).padStart(4,'0');
  await mutate(w,body,'quote_created',(guard,args)=>[st(`INSERT INTO sales_quotes(id,workspace_id,opportunity_id,reference,items_json,total_cents,valid_until,notes,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,id,w.id,o.id,reference,JSON.stringify(items),total,date(body.validUntil,'quote expiry date'),text(body.notes,'quote notes',4000),now(),now(),...args),st(`UPDATE sales_opportunities SET stage='proposal',updated_at=? WHERE id=? AND workspace_id=? AND ${guard}`,now(),o.id,w.id,...args)],{quoteId:id,reference,totalCents:total},o.id);
 }
 async function updateQuote(w,body,id){
  const q=await quote(w,id);if(q.status!=='draft')fail('Only a draft quotation can be edited.');const {items,total}=quoteFields(body);
  await mutate(w,body,'quote_updated',(guard,args)=>[st(`UPDATE sales_quotes SET items_json=?,total_cents=?,valid_until=?,notes=?,updated_at=? WHERE workspace_id=? AND id=? AND status='draft' AND ${guard}`,JSON.stringify(items),total,date(body.validUntil,'quote expiry date'),text(body.notes,'quote notes',4000),now(),w.id,id,...args)],{quoteId:id,totalCents:total},q.opportunity_id);
 }
 async function quoteStatus(w,body,id){
  const q=await quote(w,id);if(q.status!=='draft'||!['accepted','rejected','cancelled'].includes(body.status))fail('Only a draft quote can be accepted, rejected or cancelled.');
  if(body.status==='accepted'&&await one("SELECT id FROM sales_quotes WHERE workspace_id=? AND opportunity_id=? AND status='accepted'",w.id,q.opportunity_id))fail('This opportunity already has an accepted quote.');
  await mutate(w,body,'quote_'+body.status,(guard,args)=>[st(`UPDATE sales_quotes SET status=?,accepted_at=?,updated_at=? WHERE workspace_id=? AND id=? AND status='draft' AND ${guard}`,body.status,body.status==='accepted'?now():null,now(),w.id,id,...args),...(body.status==='accepted'?[st(`UPDATE sales_opportunities SET stage='won',estimated_cents=?,follow_up='',updated_at=? WHERE workspace_id=? AND id=? AND ${guard}`,q.total_cents,now(),w.id,q.opportunity_id,...args)]:[])],{quoteId:id,reference:q.reference},q.opportunity_id);
 }
 async function receipt(w,body){
  const q=await quote(w,body.quoteId);if(q.status!=='accepted')fail('Record receipts against an accepted quote.');const amount=cents(body.amountCents,'received amount',true),reference=text(body.reference,'receipt reference',120,true),receivedOn=date(body.receivedOn,'received date');if(!receivedOn)fail('Enter the date received.');
  const paid=(await one("SELECT COALESCE(SUM(amount_cents),0) AS n FROM sales_receipts WHERE workspace_id=? AND quote_id=? AND status='recorded'",w.id,q.id)).n;if(paid+amount>q.total_cents)fail('The recorded amount exceeds the unpaid quote balance.');
  if(await one("SELECT r.id FROM sales_receipts r JOIN sales_workspaces w ON w.id=r.workspace_id WHERE w.owner_id=? AND w.business_id=? AND r.reference=? AND r.status='recorded'",w.owner_id,w.business_id,reference))fail('This receipt reference is already recorded for this project.',409);
  await mutate(w,body,'receipt_recorded',(guard,args)=>[st(`INSERT INTO sales_receipts(id,workspace_id,quote_id,reference,amount_cents,received_on,notes,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,randomUUID(),w.id,q.id,reference,amount,receivedOn,text(body.notes,'receipt notes',2000),now(),...args)],{quoteId:q.id,reference,amountCents:amount},q.opportunity_id);
 }
 async function finalize(w,body,row){
  await writable(w,body);if(w.finalized_at)fail('Sales validation is already finalized. Continue managing the pipeline below.',409);
  const data=(await snapshot(w.owner_id,w.business_id,w.id)).workspace,candidates=data.candidates;
  if(candidates.some(c=>!data.opportunities.some(o=>o.candidate_id===c.id&&['won','lost'].includes(o.stage))))fail('Record at least one won or lost outcome for every candidate before finalizing Sales.');
  const ideas=candidates.map(c=>({id:c.id,name:c.name,salesSource:'owner-recorded',salesMetrics:metrics(data.opportunities.filter(o=>o.candidate_id===c.id),data.quotes.filter(q=>data.opportunities.some(o=>o.id===q.opportunity_id&&o.candidate_id===c.id)),data.receipts.filter(r=>data.quotes.some(q=>q.id===r.quote_id&&data.opportunities.some(o=>o.id===q.opportunity_id&&o.candidate_id===c.id))))})).sort((a,b)=>b.salesMetrics.receivedCents-a.salesMetrics.receivedCents||b.salesMetrics.acceptedValueCents-a.salesMetrics.acceptedValueCents||a.id-b.id);
  if(body.expectedProjectRevision!==row.revision)fail('The project changed. Refresh before finalizing.',409);const mutation=randomUUID(),guard='EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND mutation_token=?)',args=[w.owner_id,w.business_id,mutation],at=now();
  const result=await db.batch([st(`UPDATE businesses SET revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=? AND EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND revision=? AND ${activeGuard})`,mutation,at,w.owner_id,w.business_id,row.revision,w.id,w.revision),st(`UPDATE sales_workspaces SET finalized_at=?,revision=revision+1,updated_at=? WHERE id=? AND ${guard}`,at,at,w.id,...args),st(`UPDATE stage_outputs SET ideas_json=?,selected_ids_json=?,generated_at=? WHERE owner_id=? AND business_id=? AND stage=4 AND ${guard}`,JSON.stringify(ideas),JSON.stringify(ideas.map(i=>i.id)),new Date(at).toISOString(),w.owner_id,w.business_id,...args),st(`UPDATE stage_metadata SET metadata_json=? WHERE owner_id=? AND business_id=? AND stage=4 AND ${guard}`,JSON.stringify({salesWorkspaceId:w.id,salesPrepared:false,salesValidated:true,salesSource:'owner-recorded',salesFinalizedAt:new Date(at).toISOString(),agentCount:0}),w.owner_id,w.business_id,...args),st(`UPDATE jobs SET status='complete',elapsed_ms=duration_ms,last_error=NULL,updated_at=? WHERE owner_id=? AND business_id=? AND stage=4 AND ${guard}`,at,w.owner_id,w.business_id,...args),st(`INSERT INTO sales_activities(id,workspace_id,event,details_json,created_at) SELECT ?,?,'validation_finalized',?,? WHERE ${guard}`,randomUUID(),w.id,JSON.stringify({candidates:candidates.length,summary:data.summary}),at,...args)]);
  if(!result[0].meta?.changes)fail('The project or Sales data changed. Refresh before finalizing.',409);
 }
 function quoteHtml(q,o,row){const project=JSON.parse(row.record_json).params.name;return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(q.reference)+'</title><style>body{font:16px system-ui;max-width:900px;margin:50px auto;padding:24px;color:#202438}h1{color:#5146d8}table{width:100%;border-collapse:collapse}td,th{padding:15px;border-bottom:1px solid #ddd;text-align:left}p{white-space:pre-wrap;line-height:1.7}small{color:#777}@media print{body{margin:0}}</style><h1>'+esc(project)+' · commercial proposal</h1><p><strong>'+esc(q.reference)+'</strong> · '+esc(q.status)+'<br>Prepared for '+esc(o.name)+(o.company?' · '+esc(o.company):'')+'<br>'+esc(o.email)+'</p>'+(q.valid_until?'<p>Valid until '+esc(q.valid_until)+'</p>':'')+'<table><thead><tr><th>ITEM</th><th>QTY</th><th>UNIT PRICE</th><th>TOTAL</th></tr></thead><tbody>'+JSON.parse(q.items_json).map(i=>'<tr><td>'+esc(i.description)+'</td><td>'+i.quantity+'</td><td>'+money(i.unitPriceCents)+'</td><td>'+money(i.quantity*i.unitPriceCents)+'</td></tr>').join('')+'</tbody></table><h2>Total '+money(q.total_cents)+'</h2><p>'+esc(q.notes)+'</p><small>Prepared proposal. Unit prices come from owner entries or the saved offer catalogue; taxes are not calculated. This document is not a payment receipt. Acceptance status is an owner-recorded CRM entry.</small></html>';}
 async function handle(request,owner,business,suffix){
  try{
   const row=await owned(owner,business),url=new URL(request.url),method=request.method;
   if(method==='GET'&&suffix==='sales')return json(await snapshot(owner,business,url.searchParams.get('workspace')||undefined));
   let body={};if(method!=='GET'){if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')fail('Use this application to change Sales data.',403);const raw=await request.text();if(Buffer.byteLength(raw)>64000)fail('Sales request is too large.',413);try{body=JSON.parse(raw||'{}');if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();}catch{fail('Enter valid Sales data.',400);}}
   if(suffix==='sales/start'&&method==='POST')return await start(owner,business,body,row);
   const match=/^sales\/workspaces\/([A-Za-z0-9-]+)(?:\/(.*))?$/.exec(suffix);if(!match)fail('Sales action not found.',404);const w=await workspace(owner,business,match[1]),action=match[2]||'';
   if(method==='GET'&&action==='export')return new Response(JSON.stringify({project:JSON.parse(row.record_json).params.name,exportedAt:new Date(now()).toISOString(),source:'owner-recorded',...(await snapshot(owner,business,w.id)).workspace,activities:(await all('SELECT * FROM sales_activities WHERE workspace_id=? ORDER BY created_at,rowid',w.id)).map(a=>({...a,details:JSON.parse(a.details_json),details_json:undefined})),previousStageResult:w.legacy_output_json?JSON.parse(w.legacy_output_json):null},null,2),{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="BusinessEngine-sales-'+w.id+'.json"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
   const quoteDownload=/^quotes\/([A-Za-z0-9-]+)\/download$/.exec(action);if(method==='GET'&&quoteDownload){const q=await quote(w,quoteDownload[1]),o=await opportunity(w,q.opportunity_id);return new Response(quoteHtml(q,o,row),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Disposition':'attachment; filename="'+q.reference+'.html"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});}
   const followupDownload=/^followups\/([A-Za-z0-9-]+)\/download$/.exec(action);if(method==='GET'&&followupDownload){const m=await one('SELECT * FROM sales_followups WHERE workspace_id=? AND id=?',w.id,followupDownload[1]);if(!m)fail('Follow-up draft not found.',404);const o=await opportunity(w,m.opportunity_id);return new Response('To: '+o.email+'\nSubject: '+m.subject+'\n\n'+m.body+'\n',{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="BusinessEngine-sales-message-'+m.id+'.txt"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
   if(delivery&&method==='GET'){const response=await delivery.read(w,action);if(response)return response;}
   if(method!=='POST')fail('Sales action not found.',404);await writable(w,body);
   if(delivery&&await delivery.action(w,body,action,mutate)){}
   else if(automation&&await automation.action(w,body,action,mutate)){}
   else if(action==='opportunities')await writeOpportunity(w,body);
   else if(/^opportunities\/[A-Za-z0-9-]+$/.test(action))await writeOpportunity(w,body,action.split('/')[1]);
   else if(action==='import-enquiries')await importLeads(w,body);
   else if(action==='quotes')await createQuote(w,body);
   else if(/^quotes\/[A-Za-z0-9-]+$/.test(action))await updateQuote(w,body,action.split('/')[1]);
   else if(/^quotes\/[A-Za-z0-9-]+\/status$/.test(action))await quoteStatus(w,body,action.split('/')[1]);
   else if(action==='receipts')await receipt(w,body);
   else if(/^receipts\/[A-Za-z0-9-]+\/void$/.test(action)){const id=action.split('/')[1],r=await one("SELECT * FROM sales_receipts WHERE workspace_id=? AND id=? AND status='recorded'",w.id,id);if(!r)fail('Recorded receipt not found.',404);const reason=text(body.reason,'correction reason',1000,true);await mutate(w,body,'receipt_voided',(guard,args)=>[st(`UPDATE sales_receipts SET status='voided',void_reason=?,voided_at=? WHERE workspace_id=? AND id=? AND status='recorded' AND ${guard}`,reason,now(),w.id,id,...args)],{receiptId:id,reason});}
   else if(action==='finalize')await finalize(w,body,row);
   else fail('Sales action not found.',404);
   return json({ok:true,...await snapshot(owner,business,w.id)});
  }catch(error){return json({error:error.status?error.message:'The Sales action could not be saved. Refresh and try again.'},error.status||500);}
 }
 async function enrichBusiness(record,owner){const count=(await one('SELECT COUNT(*) AS n FROM sales_workspaces WHERE owner_id=? AND business_id=?',owner,record.id)).n;if(!count)return record;const received=(await one("SELECT COALESCE(SUM(r.amount_cents),0) AS n FROM sales_receipts r JOIN sales_workspaces w ON w.id=r.workspace_id WHERE w.owner_id=? AND w.business_id=? AND r.status='recorded'",owner,record.id)).n,won=(await one("SELECT COUNT(*) AS n FROM sales_opportunities o JOIN sales_workspaces w ON w.id=o.workspace_id WHERE w.owner_id=? AND w.business_id=? AND o.stage='won'",owner,record.id)).n;return {...record,salesSummary:{source:'owner-recorded',receivedCents:received,wonDeals:won,workspaces:count}};}
 return {handle,enrichBusiness,cancelDeleted(owner,business){automation?.cancelDeleted?.(owner,business);delivery?.cancelDeleted?.(owner,business);},isEligible:async(owner,business)=>!!await source(owner,business)};
}
