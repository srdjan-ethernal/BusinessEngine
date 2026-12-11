import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {emailFixture} from './fixtures/sales-email.mjs';
import {EmailDeliveryError} from '../server/resend-client.mjs';
import {createSalesEmail} from '../server/sales-email.mjs';
const DAY=86400000;
test('delivery is opt-in, sends the priced proposal once, then follows the actual first send on days 3, 7 and 14',async t=>{
 const e=await emailFixture(t),{f,client,clock}=e;await e.run();assert.equal(client.sent.length,0);assert.equal((await e.configure({authorizeSending:false})).status,422);assert.equal((await e.configure()).status,200);
 let d=await e.run();assert.equal(client.sent.length,1);assert.equal(d.messages[0].status,'accepted');assert.equal(f.snapshot.workspace.summary.wonDeals,0);assert.equal(f.snapshot.workspace.summary.receivedCents,0);assert.match(client.sent[0].payload.text,/Total: €5,000.00/);assert.match(client.sent[0].payload.html,/<table>/);assert.match(client.sent[0].payload.reply_to,/be-[a-f0-9]{48}@reply.example.com/);assert.ok(client.sent[0].payload.headers['List-Unsubscribe']);const firstKey=client.sent[0].options.idempotencyKey;
 await e.run();assert.equal(client.sent.length,1);clock.time+=3*DAY;d=await e.run();assert.equal(client.sent.length,2);assert.equal(d.messages[1].status,'accepted');clock.time+=4*DAY;await e.run();assert.equal(client.sent.length,3);clock.time+=7*DAY;d=await e.run();assert.equal(client.sent.length,4);assert.equal(d.sequences[0].status,'complete');assert.equal(new Set(client.sent.map(s=>s.options.idempotencyKey)).size,4);assert.ok(firstKey.startsWith('businessengine/'));
 const preview=await f.call(f.scope+'/sales/workspaces/'+f.snapshot.workspace.id+'/email/messages/'+d.messages[0].id);assert.equal(preview.status,200);assert.match(preview.body.payload.text,/Proposal/);assert.equal((await f.call(f.scope+'/sales/workspaces/'+f.snapshot.workspace.id+'/email/messages/'+d.messages[0].id,'GET',undefined,'other-owner')).status,404);
});
test('verified reply, bounce and opt-out each stop further follow-ups; signatures and duplicate events are checked',async t=>{
 for(const kind of ['reply','bounce','unsubscribe']){
  const e=await emailFixture(t);await e.configure();const d=await e.run(),first=d.messages[0];
  const bad=await e.f.delivery.publicFetch(new Request('https://sales.test/sales-email/webhook',{method:'POST',body:'{}'}));assert.equal(bad.status,400);
  if(kind==='reply'){const event={type:'email.received',data:{email_id:randomUUID(),to:[e.client.sent[0].payload.reply_to],from:'buyer@example.com'}};assert.equal((await e.webhook(event,'msg_reply')).status,200);assert.equal((await e.webhook(event,'msg_reply')).status,200);}
  if(kind==='bounce')assert.equal((await e.webhook({type:'email.bounced',data:{email_id:first.provider_id}})).status,200);
  if(kind==='unsubscribe'){const link=e.client.sent[0].payload.headers['List-Unsubscribe'].slice(1,-1),get=await e.f.delivery.publicFetch(new Request(link));assert.equal(get.status,200);assert.match(await get.text(),/Confirm/);assert.equal((await e.f.delivery.publicFetch(new Request(link,{method:'POST'}))).status,200);}
  e.clock.time+=4*DAY;const stopped=await e.run();assert.equal(e.client.sent.length,1,kind);assert.equal(stopped.sequences[0].status,'stopped');assert.equal(stopped.messages.filter(m=>m.status==='cancelled').length,3);
 }
});
test('provider acceptance and delivered events are distinct and out-of-order signed tags reconcile a lost response',async t=>{
 const e=await emailFixture(t,{send:()=>{throw new EmailDeliveryError('Unknown provider outcome',{uncertain:true,retryable:true});}});await e.configure();let d=await e.run();assert.equal(d.messages[0].status,'uncertain');const outboxId=e.client.sent[0].payload.tags[0].value,id=randomUUID();
 assert.equal((await e.webhook({type:'email.delivered',data:{email_id:id,tags:{be_outbox:outboxId}}})).status,200);await e.refresh();d=e.f.snapshot.workspace.emailDelivery;assert.equal(d.messages[0].status,'delivered');assert.equal(d.messages[0].provider_id,id);assert.ok(d.messages[0].delivered_at);e.clock.time+=1200000;await e.run();assert.equal(e.client.sent.length,1,'A delivery webhook prevents a duplicate retry');
});
test('uncertain retries reuse exactly the same payload and stop outside the provider deduplication window',async t=>{
 const e=await emailFixture(t,{send:()=>{throw new EmailDeliveryError('Unknown provider outcome',{uncertain:true,retryable:true});}});await e.configure();let d=await e.run();assert.equal(d.messages[0].status,'uncertain');e.clock.time+=1200000;await e.run();assert.equal(e.client.sent.length,2);assert.equal(e.client.sent[0].options.idempotencyKey,e.client.sent[1].options.idempotencyKey);assert.deepEqual(e.client.sent[0].payload,e.client.sent[1].payload);
 e.clock.time+=24*3600000;d=await e.run();assert.equal(e.client.sent.length,2);assert.equal(d.messages[0].due_at,null);assert.match(d.messages[0].last_error,/deduplication window/);assert.equal((await e.f.action('email/messages/'+d.messages[0].id+'/retry')).status,422);
});
test('changed contact, closed opportunity and upstream resets prevent dispatch',async t=>{
 for(const kind of ['contact','closed','upstream']){
  const e=await emailFixture(t);await e.configure({firstDelayMinutes:5});await e.run();assert.equal(e.client.sent.length,0);const o=e.f.snapshot.workspace.opportunities[0];
  if(kind==='contact')await e.f.action('opportunities/'+o.id,{candidateId:o.candidate_id,name:'Changed buyer',email:o.email,stage:o.stage,notes:o.notes,estimatedCents:0});
  if(kind==='closed')await e.f.action('opportunities/'+o.id,{candidateId:o.candidate_id,name:o.name,email:o.email,stage:'lost',lostReason:'Not proceeding',notes:o.notes,estimatedCents:0});
  if(kind==='upstream')await e.f.db.prepare("UPDATE jobs SET token='new-upstream' WHERE stage=3").run();e.clock.time+=6*60000;await e.f.delivery.processDue();await e.f.delivery.drain();const d=await e.f.call(e.f.scope+'/sales?workspace='+e.f.snapshot.workspace.id);assert.equal(e.client.sent.length,0);assert.equal(d.body.workspace.emailDelivery.sequences[0].status,'stopped');
 }
});
test('pause, daily limits, two-worker claims and deletion protect the durable outbox',async t=>{
 const e=await emailFixture(t);await e.configure({dailyLimit:1});await Promise.all([e.f.delivery.processDue(),e.f.delivery.processDue()]);await e.f.delivery.drain();await e.refresh();assert.equal(e.client.sent.length,1);const before=e.f.snapshot.workspace.emailDelivery;await e.configure({enabled:false});e.clock.time+=3*DAY;await e.run();assert.equal(e.client.sent.length,1);await e.configure();await e.run();assert.equal(e.client.sent.length,2);assert.equal(before.messages.length,4);
 const p=await e.f.project();assert.equal((await e.f.call(e.f.scope,'DELETE',{expectedRevision:p.revision})).status,200);for(const table of ['sales_email_settings','sales_email_sequences','sales_email_outbox','sales_email_attempts'])assert.equal((await e.f.db.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0);
});
test('separate workers share leases and owner stop cancels all pending messages',async t=>{
 const e=await emailFixture(t),second=createSalesEmail({db:e.f.db,client:e.client,now:()=>e.clock.time});t.after(()=>second.close());await e.configure();await Promise.all([e.f.delivery.processDue(),second.processDue()]);await Promise.all([e.f.delivery.drain(),second.drain()]);await e.refresh();assert.equal(e.client.sent.length,1);const seq=e.f.snapshot.workspace.emailDelivery.sequences[0];assert.equal((await e.f.action('email/sequences/'+seq.id+'/stop')).status,200);e.clock.time+=4*DAY;await e.run();assert.equal(e.client.sent.length,1);assert.equal(e.f.snapshot.workspace.emailDelivery.messages.filter(m=>m.status==='cancelled').length,3);
});
test('recipient opt-out and complaints cannot be reversed by stale delivery events',async t=>{
 const e=await emailFixture(t);await e.configure();let d=await e.run();const o=d.messages[0];await e.webhook({type:'email.complained',data:{email_id:o.provider_id}});await e.webhook({type:'email.delivered',data:{email_id:o.provider_id}});await e.refresh();d=e.f.snapshot.workspace.emailDelivery;assert.equal(d.messages[0].status,'complained');assert.equal(d.sequences[0].status,'stopped');assert.equal((await e.f.db.prepare('SELECT COUNT(*) n FROM sales_email_suppressions').first()).n,1);
});

for(const timing of ['selection','claim'])test(`pausing after scheduler ${timing} preserves the queue for an explicit resume`,async t=>{
 const e=await emailFixture(t);await e.configure();let paused=false;
 const pause=async()=>{paused=true;await e.refresh();assert.equal((await e.configure({enabled:false})).status,200);};
 const db={...e.f.db,async batch(statements){const result=await e.f.db.batch(statements);
  if(!paused&&timing==='claim'&&statements[0].sql.startsWith("UPDATE sales_email_outbox SET status='sending'"))await pause();
  return result;
 },prepare(sql){
  const wrap=statement=>new Proxy(statement,{get(target,key){
   if(key==='bind')return(...args)=>wrap(target.bind(...args));
   if(key==='all')return async()=>{const result=await target.all();
    if(!paused&&timing==='selection'&&sql.startsWith('SELECT o.* FROM sales_email_outbox o JOIN sales_email_sequences')&&result.results.length){
     await pause();
    }
    return result;
   };
   const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
  }});
  return wrap(e.f.db.prepare(sql));
 }};
 const worker=createSalesEmail({db,client:e.client,now:()=>e.clock.time});t.after(()=>worker.close());
 await worker.processDue();await worker.drain();await e.refresh();
 assert.equal(paused,true);assert.equal(e.client.sent.length,0);
 assert.equal(e.f.snapshot.workspace.emailDelivery.sequences[0].status,'active','Pause must preserve the saved delivery sequence');
 assert.equal(e.f.snapshot.workspace.emailDelivery.messages.filter(m=>m.status==='scheduled').length,4);
 assert.equal(e.f.snapshot.workspace.emailDelivery.messages[0].attempts,0,'An unsent paused message must not consume a delivery attempt');
 assert.equal(e.f.snapshot.workspace.emailDelivery.messages[0].first_attempt_at,null);
 await e.configure();await worker.processDue();await worker.drain();await e.refresh();
 assert.equal(e.client.sent.length,1);assert.equal(e.f.snapshot.workspace.emailDelivery.messages[0].status,'accepted');
});

test('a paused retry preserves earlier uncertainty and the original provider deduplication window',async t=>{
 const e=await emailFixture(t,{send:()=>{throw new EmailDeliveryError('Unknown provider outcome',{uncertain:true,retryable:true});}});
 await e.configure();const first=(await e.run()).messages[0];e.clock.time+=1200000;let paused=false;
 const db={...e.f.db,async batch(statements){const result=await e.f.db.batch(statements);
  if(!paused&&statements[0].sql.startsWith("UPDATE sales_email_outbox SET status='sending'")){
   paused=true;await e.refresh();assert.equal((await e.configure({enabled:false})).status,200);
  }
  return result;
 }};
 const worker=createSalesEmail({db,client:e.client,now:()=>e.clock.time});t.after(()=>worker.close());
 await worker.processDue();await worker.drain();await e.refresh();
 const pending=e.f.snapshot.workspace.emailDelivery.messages[0];
 assert.equal(pending.status,'uncertain');assert.equal(pending.uncertain_since,first.uncertain_since);
 assert.equal(pending.first_attempt_at,first.first_attempt_at);assert.equal(pending.attempts,1);
 assert.equal(pending.last_error,first.last_error);assert.equal(e.client.sent.length,1);
 e.clock.time+=24*3600000;await e.configure();await worker.processDue();await worker.drain();await e.refresh();
 assert.equal(e.client.sent.length,1);assert.equal(e.f.snapshot.workspace.emailDelivery.messages[0].due_at,null);
});


test('project-wide enablement never sends until the owner reviews and approves a recipient and all four messages',async t=>{
 const e=await emailFixture(t);await e.configure({approveInitial:false});await e.run();assert.equal(e.client.sent.length,0);assert.equal(e.f.snapshot.workspace.emailDelivery.sequences.length,0);
 const o=e.f.snapshot.workspace.opportunities[0],path=e.f.scope+'/sales/workspaces/'+e.f.snapshot.workspace.id+'/email/opportunities/'+o.id;
 assert.equal((await e.f.call(path+'/review','GET',undefined,'stranger')).status,404);
 assert.equal((await e.f.action('email/opportunities/'+o.id+'/queue',{authorizeSending:true})).status,409);
 const preview=await e.f.call(path+'/review');assert.equal(preview.body.review.messages.length,4);assert.equal(preview.body.review.recipient,'buyer@example.com');assert.match(preview.body.review.messages[0].text,/5,000/);
 assert.equal((await e.f.action('email/opportunities/'+o.id+'/queue',{authorizeSending:false,approvalFingerprint:preview.body.review.fingerprint})).status,422);
 assert.equal((await e.approve()).status,200);await e.run();assert.equal(e.client.sent.length,1);
 assert.equal((await e.f.db.prepare('SELECT COUNT(*) AS n FROM sales_email_approvals').first()).n,1);
});

test('legacy unapproved queues and follow-ups stay held without resetting their messages or send history',async t=>{
 for(const sentBeforeUpdate of [false,true]){
  const e=await emailFixture(t);await e.configure({firstDelayMinutes:sentBeforeUpdate?0:60});await e.run();
  await e.f.db.prepare('DELETE FROM sales_email_approvals').run();
  const before=(await e.f.db.prepare('SELECT id,payload_json,attempts,first_attempt_at FROM sales_email_outbox ORDER BY ordinal').all()).results;
  e.clock.time+=3*DAY;await e.run();assert.equal(e.client.sent.length,sentBeforeUpdate?1:0);
  assert.deepEqual((await e.f.db.prepare('SELECT id,payload_json,attempts,first_attempt_at FROM sales_email_outbox ORDER BY ordinal').all()).results,before);
  assert.equal((await e.approve()).status,200);await e.run();assert.equal(e.client.sent.length,sentBeforeUpdate?2:1);
  assert.equal((await e.f.db.prepare('SELECT COUNT(*) AS n FROM sales_email_outbox').first()).n,4);
 }
});

test('approval is bound to the reviewed recipient and message version, and altered queued payloads cannot dispatch',async t=>{
 const e=await emailFixture(t);await e.configure({approveInitial:false});
 const o=e.f.snapshot.workspace.opportunities[0],path=e.f.scope+'/sales/workspaces/'+e.f.snapshot.workspace.id+'/email/opportunities/'+o.id;
 const preview=(await e.f.call(path+'/review')).body.review;
 const message=e.f.snapshot.workspace.followups[0];await e.f.action('followups/'+message.id,{subject:'Owner changed subject',body:message.body,status:'draft'});
 assert.equal((await e.f.action('email/opportunities/'+o.id+'/queue',{authorizeSending:true,approvalFingerprint:preview.fingerprint})).status,409);
 assert.equal((await e.approve()).status,200);
 const row=await e.f.db.prepare('SELECT id,payload_json FROM sales_email_outbox WHERE ordinal=0').first(),payload=JSON.parse(row.payload_json);payload.to=['unapproved@example.org'];
 await e.f.db.prepare('UPDATE sales_email_outbox SET payload_json=? WHERE id=?').bind(JSON.stringify(payload),row.id).run();
 await e.run();assert.equal(e.client.sent.length,0);
});
