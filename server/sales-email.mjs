import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {ACTIVE_SALES_SQL} from './sales-state.mjs';
import {createResendClient,verifyResendWebhook,validEmail,EmailDeliveryError} from './resend-client.mjs';
const DAY=86400000,RETRY=1200000,WINDOW=23*3600000;
const fail=(message,status=422)=>{throw Object.assign(new Error(message),{status});};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const address=value=>String(value||'').trim().toLowerCase();
const token=()=>randomBytes(24).toString('hex');
const money=cents=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'EUR'}).format(cents/100);

export function createSalesEmail({db,env={},client=createResendClient({env}),now=Date.now,forgePolicy=false}={}){
 const st=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>st(sql,...args).first(),all=async(sql,...args)=>(await st(sql,...args).all()).results;
 const active=new Map();let closed=false;
 const current=id=>one('SELECT * FROM sales_workspaces WHERE id=? AND '+ACTIVE_SALES_SQL,id);
 const settings=async id=>await one('SELECT * FROM sales_email_settings WHERE workspace_id=?',id)||{enabled:0,signature:'',daily_limit:25,first_delay_minutes:5};
 const config=()=>client.configuration();
 async function activity(w,kind,details={},opportunityId=null){await st('INSERT INTO sales_activities(id,workspace_id,opportunity_id,event,details_json,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sales_workspaces WHERE id=?)',randomUUID(),w.id,opportunityId,kind,JSON.stringify(details),now(),w.id).run();}
 async function snapshot(w){const cfg=config(),s=await settings(w.id),sequences=await all('SELECT s.id,s.opportunity_id,s.job_id,s.recipient,s.status,s.stop_reason,s.first_sent_at,s.created_at,s.updated_at,a.approved_at FROM sales_email_sequences s LEFT JOIN sales_email_approvals a ON a.sequence_id=s.id WHERE s.workspace_id=? ORDER BY s.created_at DESC,s.id',w.id);
  return {emailDelivery:{available:true,ready:cfg.ready,reason:cfg.reason,provider:'resend',from:cfg.from,replyDomain:cfg.replyDomain,webhookUrl:cfg.origin?cfg.origin+'/sales-email/webhook':'',enabled:!!s.enabled,approvalRequired:true,signature:s.signature,dailyLimit:s.daily_limit,firstDelayMinutes:s.first_delay_minutes,sequences,
   messages:await all('SELECT o.id,o.sequence_id,o.ordinal,o.day_offset,o.status,o.due_at,o.attempts,o.provider_id,o.accepted_at,o.delivered_at,o.last_error,o.uncertain_since,o.first_attempt_at,o.created_at FROM sales_email_outbox o JOIN sales_email_sequences s ON s.id=o.sequence_id WHERE s.workspace_id=? ORDER BY s.created_at DESC,o.ordinal',w.id),
   events:await all('SELECT e.id,e.sequence_id,e.outbox_id,e.provider_id,e.event,e.created_at FROM sales_email_events e JOIN sales_email_sequences s ON s.id=e.sequence_id WHERE s.workspace_id=? ORDER BY e.created_at DESC,e.rowid DESC LIMIT 100',w.id)}};
 }
 async function dataFor(w,opportunityId){
  const o=await one('SELECT * FROM sales_opportunities WHERE workspace_id=? AND id=?',w.id,opportunityId);if(!o)fail('Opportunity not found.',404);if(['won','lost'].includes(o.stage))fail('The opportunity is closed.');if(!validEmail(o.email))fail('A valid customer email is required.');
  if(await one('SELECT 1 FROM sales_email_suppressions WHERE owner_id=? AND business_id=? AND email=?',w.owner_id,w.business_id,address(o.email)))fail('Automatic email is stopped for this recipient.');
  const j=await one("SELECT * FROM sales_ai_jobs WHERE workspace_id=? AND opportunity_id=? AND status='ready' ORDER BY version DESC LIMIT 1",w.id,o.id);if(!j)fail('Prepare AI reply and follow-up drafts first.');
  const messages=await all('SELECT id,ordinal,day_offset,subject,body,status FROM sales_followups WHERE workspace_id=? AND opportunity_id=? AND job_id=? ORDER BY ordinal',w.id,o.id,j.id);
  if(messages.length!==4||messages.some((m,n)=>m.ordinal!==n||m.status!=='draft'))fail('All four messages must be available as drafts before automatic delivery.');
  const q=j.quote_id?await one("SELECT * FROM sales_quotes WHERE id=? AND workspace_id=? AND opportunity_id=? AND status='draft'",j.quote_id,w.id,o.id):null;if(j.quote_id&&!q)fail('The quotation is no longer a draft.');
  if(forgePolicy){const business=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',w.owner_id,w.business_id);if(!business||JSON.parse(business.record_json).params.forgePolicyVersion!==1)fail('Legacy email delivery is paused. Create a FORGE B2B version and review new paid-pilot terms.');if(!o.company||!q||!await one("SELECT id FROM forge_pilots WHERE owner_id=? AND business_id=? AND ((json_extract(data_json,'$.quoteId')=? AND status='offered') OR (status='closed' AND (json_extract(data_json,'$.annualQuoteId')=? OR EXISTS(SELECT 1 FROM json_each(data_json,'$.renewalOffers') r WHERE json_extract(r.value,'$.quoteId')=? AND json_extract(r.value,'$.sourceTermVersion')=json_extract(data_json,'$.annualTerm.version') AND json_extract(r.value,'$.sourceQuoteId')=json_extract(data_json,'$.annualQuoteId') AND json_extract(data_json,'$.annualTerm.quoteId')=json_extract(data_json,'$.annualQuoteId') AND json_type(data_json,'$.annualOnboarding.handover')='object' AND COALESCE(json_extract(data_json,'$.annualTerm.renewalReview.decision'),'')!='not_renewing'))))",w.owner_id,w.business_id,q.id,q.id,q.id))fail('Send only a current paid-pilot or annual subscription quote linked to this B2B workflow.');}
  if(q?.valid_until&&q.valid_until<new Date(now()).toISOString().slice(0,10))fail('The quotation has expired.');
  const extraQuotes=await all('SELECT id,status,items_json,total_cents,notes,valid_until FROM sales_quotes WHERE workspace_id=? AND opportunity_id=? ORDER BY id',w.id,o.id),s=await settings(w.id);
  return {opportunity:o,job:j,messages,quote:q,signature:s.signature,inputHash:hash({name:o.name,email:address(o.email),company:o.company,notes:o.notes,job:j.id,messages,quotes:extraQuotes,signature:s.signature})};
 }
 function payloadFor(d,sequence,message,cfg,outboxId){
  const q=d.quote,items=q?JSON.parse(q.items_json):[],quoteText=q?'\n\nProposal '+q.reference+'\n'+items.map(i=>i.description+' | '+i.quantity+' × '+money(i.unitPriceCents)+' = '+money(i.quantity*i.unitPriceCents)).join('\n')+'\nTotal: '+money(q.total_cents)+(q.valid_until?'\nValid until: '+q.valid_until:'')+'\n'+q.notes+'\nTaxes are not calculated.':'';
  const quoted=q?'<section><h2>Proposal '+esc(q.reference)+'</h2><table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Total</th></tr></thead><tbody>'+items.map(i=>'<tr><td>'+esc(i.description)+'</td><td>'+i.quantity+'</td><td>'+money(i.unitPriceCents)+'</td><td>'+money(i.quantity*i.unitPriceCents)+'</td></tr>').join('')+'</tbody></table><p><strong>Total: '+money(q.total_cents)+'</strong></p>'+(q.valid_until?'<p>Valid until '+esc(q.valid_until)+'</p>':'')+'<p>'+esc(q.notes).replaceAll('\n','<br>')+'</p><small>Taxes are not calculated.</small></section>':'';
  const unsub=cfg.origin+'/sales-email/unsubscribe/'+sequence.unsubscribe_token,footer='\n\n'+d.signature+'\nYou are receiving this response to your enquiry. Stop follow-ups: '+unsub;
  return {...(q&&message.ordinal===0?{attachments:[{filename:q.reference+'.txt',content:Buffer.from(quoteText.trim()).toString('base64')}]}:{}),from:cfg.from,to:[d.opportunity.email],reply_to:'be-'+sequence.reply_token+'@'+cfg.replyDomain,subject:message.subject,text:message.body+(message.ordinal===0?quoteText:'')+footer,
   html:'<!doctype html><html lang="en"><meta charset="utf-8"><body style="font-family:Arial,sans-serif;line-height:1.7;color:#202438;max-width:760px;margin:24px auto;padding:20px"><p>'+esc(message.body).replaceAll('\n','<br>')+'</p>'+(message.ordinal===0?quoted:'')+'<p>'+esc(d.signature).replaceAll('\n','<br>')+'</p><hr><small>You are receiving this response to your enquiry. <a href="'+esc(unsub)+'">Stop follow-ups</a>.</small></body></html>',headers:{'List-Unsubscribe':'<'+unsub+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},tags:[{name:'be_outbox',value:outboxId}]};
 }
 async function deliveryReview(w,opportunityId){
  const cfg=config();if(!cfg.ready)fail(cfg.reason);
  const d=await dataFor(w,opportunityId);
  const existing=await one("SELECT * FROM sales_email_sequences WHERE workspace_id=? AND opportunity_id=? AND status='active'",w.id,opportunityId);
  if(existing&&(existing.input_hash!==d.inputHash||existing.connector_hash!==cfg.fingerprint))fail('The sequence inputs or sender changed. Stop this sequence and prepare a new version.');
  const payloads=existing?(await all('SELECT payload_json FROM sales_email_outbox WHERE sequence_id=? ORDER BY ordinal',existing.id)).map(row=>JSON.parse(row.payload_json)):d.messages.map(m=>payloadFor(d,{reply_token:'preview',unsubscribe_token:'preview'},m,cfg,'preview'));
  if(payloads.length!==4)fail('All four messages must be available for review.');
  const fingerprint=hash({workspace:w.id,opportunity:opportunityId,sequence:existing?.id||null,recipient:address(d.opportunity.email),inputHash:d.inputHash,connector:cfg.fingerprint,payloads});
  return {d,existing,payloads,fingerprint,recipient:d.opportunity.email,from:cfg.from};
 }
 async function approved(sequence){
  const approval=await one('SELECT a.* FROM sales_email_approvals a JOIN sales_email_sequences s ON s.id=a.sequence_id JOIN sales_workspaces w ON w.id=s.workspace_id WHERE a.sequence_id=? AND a.owner_id=w.owner_id',sequence.id);
  if(!approval||approval.recipient!==address(sequence.recipient)||approval.input_hash!==sequence.input_hash||approval.connector_hash!==sequence.connector_hash)return false;
  const payloads=await all('SELECT payload_json FROM sales_email_outbox WHERE sequence_id=? ORDER BY ordinal',sequence.id);
  return payloads.length===4&&approval.payload_hash===hash(payloads.map(row=>JSON.parse(row.payload_json)));
 }
 async function enqueue(w,opportunityId,body,mutate,manual=false){
  if(!manual)fail('Review and approve this recipient and all messages before scheduling delivery.');
  const cfg=config();if(!cfg.ready)fail(cfg.reason);const s=await settings(w.id);if(!s.enabled)fail('Enable email delivery for this project first.');
  const review=await deliveryReview(w,opportunityId),{d,existing}=review;
  if(typeof body.approvalFingerprint!=='string'||body.approvalFingerprint!==review.fingerprint)fail('Review the current recipient, quotation and all four messages before approving delivery.',409);
  const at=now(),approval=(sequence,payloads,guard,args)=>st(`INSERT INTO sales_email_approvals(sequence_id,owner_id,recipient,input_hash,connector_hash,payload_hash,approved_at) SELECT ?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(sequence_id) DO UPDATE SET owner_id=excluded.owner_id,recipient=excluded.recipient,input_hash=excluded.input_hash,connector_hash=excluded.connector_hash,payload_hash=excluded.payload_hash,approved_at=excluded.approved_at`,sequence.id,w.owner_id,address(d.opportunity.email),d.inputHash,cfg.fingerprint,hash(payloads),at,...args);
  if(existing){
   await mutate(w,body,'email_sequence_approved',(guard,args)=>[approval(existing,review.payloads,guard,args)],{sequenceId:existing.id,recipient:d.opportunity.email},opportunityId);return;
  }
  const prior=await all('SELECT * FROM sales_email_sequences WHERE workspace_id=? AND opportunity_id=?',w.id,opportunityId);
  if(await one("SELECT s.id FROM sales_email_sequences s JOIN sales_workspaces w ON w.id=s.workspace_id WHERE w.owner_id=? AND w.business_id=? AND lower(s.recipient)=? AND s.status='active'",w.owner_id,w.business_id,address(d.opportunity.email)))fail('This recipient already has an active delivery sequence.');
  if(prior.some(p=>p.first_sent_at))fail('This opportunity already has a sent delivery sequence. Review it in Email delivery.');
  if(prior.length&&await one("SELECT o.id FROM sales_email_outbox o JOIN sales_email_sequences s ON s.id=o.sequence_id WHERE s.workspace_id=? AND s.opportunity_id=? AND (o.uncertain_since IS NOT NULL OR o.status IN ('sending','accepted','delivered'))",w.id,opportunityId))fail('An earlier delivery may have reached the customer. Check Resend before sending another initial message.');
  const seq={id:randomUUID(),reply_token:token(),unsubscribe_token:token()},outbox=d.messages.map(m=>({id:randomUUID(),message:m}));
  const payloads=outbox.map(({id,message})=>payloadFor(d,seq,message,cfg,id));
  const queries=(guard,args)=>[
   st(`INSERT INTO sales_email_sequences(id,workspace_id,opportunity_id,job_id,recipient,reply_token,unsubscribe_token,input_hash,connector_hash,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,seq.id,w.id,opportunityId,d.job.id,d.opportunity.email,seq.reply_token,seq.unsubscribe_token,d.inputHash,cfg.fingerprint,at,at,...args),
   ...outbox.map(({id,message:m},i)=>st(`INSERT INTO sales_email_outbox(id,sequence_id,ordinal,day_offset,payload_json,due_at,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,id,seq.id,m.ordinal,m.day_offset,JSON.stringify(payloads[i]),m.ordinal===0?at+s.first_delay_minutes*60000:null,at,at,...args)),
   approval(seq,payloads,guard,args)
  ];
  await mutate(w,body,'email_sequence_approved',queries,{sequenceId:seq.id,recipient:d.opportunity.email,messages:4},opportunityId);
 }

 async function stop(sequenceId,reason,suppress=false){
  const s=await one('SELECT s.*,w.owner_id,w.business_id FROM sales_email_sequences s JOIN sales_workspaces w ON w.id=s.workspace_id WHERE s.id=?',sequenceId);if(!s)return;
  const at=now();await db.batch([st("UPDATE sales_email_sequences SET status='stopped',stop_reason=?,updated_at=? WHERE id=?",reason,at,s.id),st("UPDATE sales_email_outbox SET status='cancelled',due_at=NULL,last_error=?,updated_at=? WHERE sequence_id=? AND status IN ('scheduled','failed','uncertain')",reason,at,s.id),...(suppress?[st('INSERT OR IGNORE INTO sales_email_suppressions(owner_id,business_id,email,reason,created_at) VALUES(?,?,?,?,?)',s.owner_id,s.business_id,address(s.recipient),reason,at)]:[])]);
  for(const entry of active.values())if(entry.sequence===s.id)entry.controller.abort();await activity({id:s.workspace_id},'email_sequence_stopped',{sequenceId:s.id,reason},s.opportunity_id);
 }
 async function action(w,body,path,mutate){
  if(path==='email/settings'){
   if(typeof body.enabled!=='boolean')fail('Choose whether automatic email delivery is enabled.');
   if(body.enabled&&body.authorizeSending!==true)fail('Authorize sending these offers and follow-ups to Marketing enquiries.');
   if(body.enabled&&!config().ready)fail(config().reason);
   if(typeof body.signature!=='string'||!body.signature.trim()||body.signature.length>1000||!Number.isInteger(body.dailyLimit)||body.dailyLimit<1||body.dailyLimit>1000||!Number.isInteger(body.firstDelayMinutes)||body.firstDelayMinutes<0||body.firstDelayMinutes>1440)fail('Enter a signature, daily limit and initial delay.');
   await mutate(w,body,body.enabled?'email_delivery_enabled':'email_delivery_paused',(guard,args)=>[st(`INSERT INTO sales_email_settings(workspace_id,enabled,signature,daily_limit,first_delay_minutes,updated_at) SELECT ?,?,?,?,?,? WHERE ${guard} ON CONFLICT(workspace_id) DO UPDATE SET enabled=excluded.enabled,signature=excluded.signature,daily_limit=excluded.daily_limit,first_delay_minutes=excluded.first_delay_minutes,updated_at=excluded.updated_at`,w.id,body.enabled?1:0,body.signature.trim(),body.dailyLimit,body.firstDelayMinutes,now(),...args)]);
   if(!body.enabled)for(const entry of active.values())if(entry.workspace===w.id)entry.controller.abort();return true;
  }
  const queue=/^email\/opportunities\/([A-Za-z0-9-]+)\/queue$/.exec(path);if(queue){if(body.authorizeSending!==true)fail('Authorize this delivery sequence.');await enqueue(w,queue[1],body,mutate,true);return true;}
  const stopping=/^email\/sequences\/([A-Za-z0-9-]+)\/stop$/.exec(path);if(stopping){const s=await one('SELECT id FROM sales_email_sequences WHERE id=? AND workspace_id=?',stopping[1],w.id);if(!s)fail('Delivery sequence not found.',404);await mutate(w,body,'email_stop_requested',(guard,args)=>[st(`UPDATE sales_email_sequences SET status='stopped',stop_reason='Stopped by the owner.',updated_at=? WHERE id=? AND ${guard}`,now(),s.id,...args),st(`UPDATE sales_email_outbox SET status='cancelled',due_at=NULL,last_error='Stopped by the owner.',updated_at=? WHERE sequence_id=? AND status IN ('scheduled','failed','uncertain') AND ${guard}`,now(),s.id,...args)],{sequenceId:s.id});await stop(s.id,'Stopped by the owner.');return true;}
  const retry=/^email\/messages\/([A-Za-z0-9-]+)\/retry$/.exec(path);if(retry){const o=await one('SELECT o.* FROM sales_email_outbox o JOIN sales_email_sequences s ON s.id=o.sequence_id WHERE o.id=? AND s.workspace_id=? AND s.status=\'active\'',retry[1],w.id);if(!o||!['failed','uncertain'].includes(o.status))fail('This message cannot be retried.');if(o.uncertain_since&&now()-o.first_attempt_at>=WINDOW)fail('The deduplication window has expired. Check Resend; do not resend an uncertain message.');await mutate(w,body,'email_retry_requested',(guard,args)=>[st(`UPDATE sales_email_outbox SET due_at=?,updated_at=? WHERE id=? AND ${guard}`,now(),now(),o.id,...args)],{messageId:o.id});return true;}
  return false;
 }
 async function guard(o){
  const row=await one('SELECT s.*,w.owner_id,w.business_id FROM sales_email_sequences s JOIN sales_workspaces w ON w.id=s.workspace_id WHERE s.id=?',o.sequence_id);if(!row||row.status!=='active'||!await approved(row))return null;
  const w=await current(row.workspace_id),cfg=config(),s=await settings(row.workspace_id);if(!w||!s.enabled||!cfg.ready||row.connector_hash!==cfg.fingerprint)return null;
  try{const d=await dataFor(w,row.opportunity_id);if(d.inputHash!==row.input_hash)return null;}catch{return null;}
  if(o.ordinal>0&&!await one("SELECT id FROM sales_email_outbox WHERE sequence_id=? AND ordinal=? AND status IN ('accepted','delivered')",row.id,o.ordinal-1))return null;
  return {sequence:row,w,settings:s};
 }
 async function accept(o,providerId){
  const at=now();await db.batch([st("UPDATE sales_email_outbox SET provider_id=?,status=CASE WHEN status IN ('delivered','bounced','complained') THEN status ELSE 'accepted' END,accepted_at=COALESCE(accepted_at,?),lease_token='',lease_expires=0,last_error=NULL,updated_at=? WHERE id=?",providerId,at,at,o.id),st('UPDATE sales_email_sequences SET first_sent_at=COALESCE(first_sent_at,?),updated_at=? WHERE id=? AND ?=0',at,at,o.sequence_id,o.ordinal)]);
  const seq=await one('SELECT * FROM sales_email_sequences WHERE id=?',o.sequence_id);if(!seq)return;
  const next=await one('SELECT * FROM sales_email_outbox WHERE sequence_id=? AND ordinal=?',seq.id,o.ordinal+1);if(next&&seq.first_sent_at&&seq.status==='active')await st("UPDATE sales_email_outbox SET due_at=COALESCE(due_at,?),updated_at=? WHERE id=? AND status='scheduled'",Math.max(seq.first_sent_at+next.day_offset*DAY,at+DAY),at,next.id).run();
  if(o.ordinal===3&&seq.status==='active')await st("UPDATE sales_email_sequences SET status='complete',updated_at=? WHERE id=? AND status='active'",at,seq.id).run();
 }
 async function applyEvents(){
  const events=await all("SELECT e.* FROM sales_email_events e WHERE e.applied=0 AND (e.reply_token IS NOT NULL OR EXISTS(SELECT 1 FROM sales_email_outbox o WHERE o.provider_id=e.provider_id OR o.id=e.outbox_tag)) ORDER BY e.created_at,e.rowid LIMIT 100");
  for(const e of events){
   if(e.event==='email.received'){
    const seq=await one('SELECT * FROM sales_email_sequences WHERE reply_token=?',e.reply_token);if(!seq){await st('UPDATE sales_email_events SET applied=1 WHERE id=?',e.id).run();continue;}
    const w=await one('SELECT owner_id,business_id FROM sales_workspaces WHERE id=?',seq.workspace_id),matches=await all('SELECT s.id FROM sales_email_sequences s JOIN sales_workspaces w ON w.id=s.workspace_id WHERE w.owner_id=? AND w.business_id=? AND lower(s.recipient)=?',w.owner_id,w.business_id,address(seq.recipient));for(const m of matches)await stop(m.id,'Customer reply received.');await st('UPDATE sales_email_events SET sequence_id=?,applied=1 WHERE id=?',seq.id,e.id).run();continue;
   }
   const o=await one('SELECT * FROM sales_email_outbox WHERE provider_id=? OR id=?',e.provider_id,e.outbox_tag);if(!o)continue;if(o.provider_id&&o.provider_id!==e.provider_id){await st('UPDATE sales_email_events SET applied=1 WHERE id=?',e.id).run();continue;}
   // The provider-signed tag also reconciles responses lost before email_id was saved.
   if(!o.provider_id&&e.provider_id)await st('UPDATE sales_email_outbox SET provider_id=? WHERE id=? AND provider_id IS NULL',e.provider_id,o.id).run();
   if(['email.sent','email.delivered'].includes(e.event)&&!o.accepted_at)await accept(o,e.provider_id);
   if(e.event==='email.delivered')await st("UPDATE sales_email_outbox SET status=CASE WHEN status IN ('bounced','complained') THEN status ELSE 'delivered' END,delivered_at=COALESCE(delivered_at,?),updated_at=? WHERE id=?",now(),now(),o.id).run();
   if(['email.bounced','email.complained','email.suppressed','email.failed'].includes(e.event)){await st("UPDATE sales_email_outbox SET status=?,last_error=?,lease_token='',lease_expires=0,due_at=NULL,updated_at=? WHERE id=?",e.event==='email.complained'?'complained':e.event==='email.bounced'?'bounced':'failed',e.event,now(),o.id).run();await stop(o.sequence_id,e.event,e.event!=='email.failed');}
   await st('UPDATE sales_email_events SET sequence_id=?,outbox_id=?,applied=1 WHERE id=?',o.sequence_id,o.id,e.id).run();
  }
 }
 async function publicFetch(request){
  const url=new URL(request.url);
  if(url.pathname==='/sales-email/webhook'){
   if(request.method!=='POST')return new Response('Method not allowed',{status:405});const cfg=config();if(!cfg.webhookSecret)return new Response('Webhook is not configured',{status:503});
   const raw=await request.text();if(Buffer.byteLength(raw)>128000)return new Response('Request too large',{status:413});let verified;try{verified=verifyResendWebhook(raw,request.headers,cfg.webhookSecret,now());}catch{return new Response('Invalid webhook signature',{status:400});}
   const e=verified.event;if(!e||typeof e.type!=='string'||!e.data||!['email.received','email.sent','email.delivered','email.bounced','email.complained','email.suppressed','email.failed'].includes(e.type))return json({ok:true});
   const providerId=typeof e.data.email_id==='string'&&/^[A-Za-z0-9_-]{10,100}$/.test(e.data.email_id)?e.data.email_id:null;
   const recipients=Array.isArray(e.data.to)?e.data.to:typeof e.data.to==='string'?[e.data.to]:[],tokens=recipients.map(to=>/be-([a-f0-9]{48})@/i.exec(String(to))?.[1]).filter(Boolean);
   const tag=Array.isArray(e.data.tags)?e.data.tags.find(t=>t.name==='be_outbox')?.value:e.data.tags?.be_outbox,outboxTag=typeof tag==='string'&&/^[A-Za-z0-9-]{20,80}$/.test(tag)?tag:null;
   if(e.type==='email.received'&&!tokens.length)return json({ok:true});
   const reply=e.type==='email.received'?tokens[0]:null;
   await st('INSERT OR IGNORE INTO sales_email_events(id,provider_id,reply_token,outbox_tag,event,created_at) VALUES(?,?,?,?,?,?)',verified.id,providerId,reply,outboxTag,e.type,now()).run();await applyEvents();return json({ok:true});
  }
  const unsubscribe=/^\/sales-email\/unsubscribe\/([a-f0-9]{48})$/.exec(url.pathname);
  if(unsubscribe){const seq=await one('SELECT s.*,w.owner_id,w.business_id FROM sales_email_sequences s JOIN sales_workspaces w ON w.id=s.workspace_id WHERE s.unsubscribe_token=?',unsubscribe[1]);
   if(request.method==='POST'){if(seq){await st('INSERT OR IGNORE INTO sales_email_suppressions(owner_id,business_id,email,reason,created_at) VALUES(?,?,?,?,?)',seq.owner_id,seq.business_id,address(seq.recipient),'Recipient opted out.',now()).run();const rows=await all('SELECT s.id FROM sales_email_sequences s JOIN sales_workspaces w ON w.id=s.workspace_id WHERE w.owner_id=? AND w.business_id=? AND lower(s.recipient)=?',seq.owner_id,seq.business_id,address(seq.recipient));for(const s of rows)await stop(s.id,'Recipient opted out.');}return new Response('Follow-up emails stopped.',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
   if(request.method==='GET')return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Stop follow-up emails</title><body><h1>Stop follow-up emails</h1><p>Confirm to stop further follow-up emails from this business.</p><form method="post"><button>Stop follow-up emails</button></form></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; form-action 'self'; base-uri 'none'"}});
  }
  return new Response('Not found',{status:404});
 }
 async function dispatch(o){
  const g=await guard(o);if(!g){
   const sequence=await one('SELECT workspace_id,status FROM sales_email_sequences WHERE id=?',o.sequence_id);
   if(!sequence||sequence.status!=='active')return;
   // A pause can happen after the scheduler selected its due rows. Keep the
   // existing sequence and payloads so explicitly resuming can continue them.
   if(await current(sequence.workspace_id)&&!(await settings(sequence.workspace_id)).enabled)return;
   await stop(o.sequence_id,'Inputs changed, recipient stopped or email delivery is unavailable.');return;
  }
  if(o.uncertain_since&&now()-o.first_attempt_at>=WINDOW){await st('UPDATE sales_email_outbox SET due_at=NULL,last_error=? WHERE id=?','Unknown delivery outside the deduplication window. Check Resend before any resend.',o.id).run();return;}
  const lease=randomUUID(),at=now(),day=Math.floor(at/DAY)*DAY,claimed=await db.batch([
   st("UPDATE sales_email_outbox SET status='sending',lease_token=?,lease_expires=?,attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,?),updated_at=? WHERE id=? AND status IN ('scheduled','failed','uncertain') AND due_at<=? AND (SELECT COUNT(*) FROM sales_email_attempts a JOIN sales_email_outbox b ON b.id=a.outbox_id JOIN sales_email_sequences s ON s.id=b.sequence_id WHERE s.workspace_id=? AND a.created_at>=?)<?",lease,at+120000,at,at,o.id,at,g.w.id,day,g.settings.daily_limit),
   st("INSERT INTO sales_email_attempts(id,outbox_id,created_at,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM sales_email_outbox WHERE id=? AND lease_token=?)",lease,o.id,at,at,o.id,lease)
  ]);if(!claimed[0].meta?.changes)return;
  const controller=new AbortController(),entry={controller,sequence:o.sequence_id,workspace:g.w.id,owner:g.w.owner_id,business:g.w.business_id,promise:null};active.set(o.id,entry);
  entry.promise=(async()=>{
   let dispatched=false;
   try{
    const fresh=await guard(o);if(!fresh||!await one("SELECT id FROM sales_email_outbox WHERE id=? AND status='sending' AND lease_token=? AND EXISTS(SELECT 1 FROM sales_email_sequences s WHERE s.id=sales_email_outbox.sequence_id AND s.status='active') AND EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND revision=? AND "+ACTIVE_SALES_SQL+" AND EXISTS(SELECT 1 FROM sales_email_settings WHERE workspace_id=sales_workspaces.id AND enabled=1))",o.id,lease,fresh.w.id,fresh.w.revision))throw new EmailDeliveryError('Sales changed before sending. The message was not dispatched.',{retryable:true});
    dispatched=true;const response=await client.send(JSON.parse(o.payload_json),{idempotencyKey:'businessengine/'+o.id,signal:controller.signal});
    if(!await one('SELECT id FROM sales_email_outbox WHERE id=?',o.id))return;
    await accept(o,response.id);await st("UPDATE sales_email_attempts SET outcome='accepted',updated_at=? WHERE id=?",now(),lease).run();await activity(g.w,'email_accepted_by_resend',{messageId:o.id,providerId:response.id,recipient:g.sequence.recipient},g.sequence.opportunity_id);await applyEvents();
   }catch(error){
    if(!dispatched&&await current(g.w.id)&&!(await settings(g.w.id)).enabled){
     // Nothing reached the provider. Release this claim instead of recording a
     // failed/uncertain send or delaying a deliberate resume for twenty minutes.
     await db.batch([
      st("UPDATE sales_email_outbox SET status=CASE WHEN EXISTS(SELECT 1 FROM sales_email_sequences WHERE id=sequence_id AND status='active') THEN ? ELSE 'cancelled' END,due_at=CASE WHEN EXISTS(SELECT 1 FROM sales_email_sequences WHERE id=sequence_id AND status='active') THEN due_at ELSE NULL END,attempts=MAX(0,attempts-1),first_attempt_at=CASE WHEN attempts=1 THEN NULL ELSE first_attempt_at END,last_error=?,lease_token='',lease_expires=0,updated_at=? WHERE id=? AND status='sending' AND lease_token=?",o.status,o.last_error??null,now(),o.id,lease),
      st('DELETE FROM sales_email_attempts WHERE id=?',lease)
     ]);return;
    }
    const uncertain=error.uncertain===true||!(error instanceof EmailDeliveryError),retry=error.retryable===true||uncertain;
    await st("UPDATE sales_email_outbox SET status=?,due_at=?,uncertain_since=CASE WHEN ? THEN COALESCE(uncertain_since,?) ELSE uncertain_since END,last_error=?,lease_token='',lease_expires=0,updated_at=? WHERE id=? AND status='sending' AND lease_token=?",uncertain?'uncertain':'failed',retry?now()+RETRY:null,uncertain?1:0,now(),error instanceof EmailDeliveryError?error.message:'Email delivery outcome is unknown. Check Resend before resending.',now(),o.id,lease).run();await st('UPDATE sales_email_attempts SET outcome=?,updated_at=? WHERE id=?',uncertain?'uncertain':'failed',now(),lease).run();
   }
  })().finally(()=>active.delete(o.id));
 }
 async function processDue(){
  if(closed)return;
  await st("UPDATE sales_email_outbox SET status='uncertain',uncertain_since=COALESCE(uncertain_since,?),due_at=?,last_error='The worker stopped before dispatch was confirmed. Retrying uses the same message identifier.',lease_token='',lease_expires=0,updated_at=? WHERE status='sending' AND lease_expires<=?",now(),now(),now(),now()).run();
  await applyEvents();const cfg=config();if(!cfg.ready)return;
  const live=await all("SELECT s.id,s.workspace_id FROM sales_email_sequences s WHERE s.status='active'");for(const s of live){if(!await current(s.workspace_id))await stop(s.id,'Upstream project inputs changed.');}
  if(active.size>=2)return;
  const due=await all("SELECT o.* FROM sales_email_outbox o JOIN sales_email_sequences s ON s.id=o.sequence_id JOIN sales_email_settings t ON t.workspace_id=s.workspace_id WHERE s.status='active' AND t.enabled=1 AND EXISTS(SELECT 1 FROM sales_email_approvals a WHERE a.sequence_id=s.id) AND o.status IN ('scheduled','failed','uncertain') AND o.due_at<=? ORDER BY o.due_at,o.ordinal LIMIT ?",now(),2-active.size);for(const o of due)await dispatch(o);
 }
 async function read(w,path){
  const review=/^email\/opportunities\/([A-Za-z0-9-]+)\/review$/.exec(path);
  if(review){const r=await deliveryReview(w,review[1]);return json({review:{fingerprint:r.fingerprint,recipient:r.recipient,from:r.from,existingSequenceId:r.existing?.id||null,messages:r.payloads.map((p,i)=>({ordinal:i,dayOffset:[0,3,7,14][i],subject:p.subject,text:p.text}))}});}
  const m=/^email\/messages\/([A-Za-z0-9-]+)$/.exec(path);if(!m)return null;const row=await one('SELECT o.payload_json,o.status FROM sales_email_outbox o JOIN sales_email_sequences s ON s.id=o.sequence_id WHERE o.id=? AND s.workspace_id=?',m[1],w.id);if(!row)fail('Email not found.',404);return json({status:row.status,payload:JSON.parse(row.payload_json)});}
 return {readiness(){const cfg=config();return {ready:cfg.ready,reason:cfg.reason};},snapshot,action,read,processDue,publicFetch,cancelDeleted(owner,business){for(const entry of active.values())if(entry.owner===owner&&entry.business===business)entry.controller.abort();},async drain(){while(active.size)await Promise.allSettled([...active.values()].map(e=>e.promise));},async close(){closed=true;for(const entry of active.values())entry.controller.abort();await Promise.allSettled([...active.values()].map(e=>e.promise));}};
}
