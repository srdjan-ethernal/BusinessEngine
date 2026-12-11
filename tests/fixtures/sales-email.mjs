import {randomUUID,createHmac} from 'node:crypto';
import {salesFixture} from './sales.mjs';
import {marketingSalesInput,salesDraftMock} from './sales-ai.mjs';
export function emailMock({send}={}){const sent=[],cfg={ready:true,reason:'',from:'Robot Factory <sales@example.com>',replyDomain:'reply.example.com',origin:'https://sales.test',webhookSecret:'whsec_'+Buffer.alloc(32,7).toString('base64'),fingerprint:'test-email-connection'};
 return {sent,cfg,configuration:()=>cfg,async send(payload,options){sent.push({payload,options});if(send)return send(payload,options,sent.length);return {id:randomUUID()};}};
}
export async function emailFixture(t,options={}){
 const clock={time:Date.UTC(2026,11,11,10)},client=emailMock(options),settings={ready:true,client:salesDraftMock(),provider:'openai',model:'test-model',tokenLimit:100000},f=await salesFixture({emailClient:client,configuration:()=>settings,now:()=>clock.time});
 t.after(async()=>{await f.delivery.close();await f.automation.close();f.close();});await marketingSalesInput(f);await f.start();await f.automation.processDue();await f.automation.drain();await f.start();
 const refresh=()=>f.start();
 async function approve(opportunityId=f.snapshot.workspace.opportunities[0].id){
  const review=await f.call(f.scope+'/sales/workspaces/'+f.snapshot.workspace.id+'/email/opportunities/'+opportunityId+'/review');
  if(review.status!==200)throw new Error(JSON.stringify(review.body));
  return f.action('email/opportunities/'+opportunityId+'/queue',{authorizeSending:true,approvalFingerprint:review.body.review.fingerprint});
 }
 async function configure(extra={}){
  const {approveInitial=true,...settings}=extra;
  const result=await f.action('email/settings',{enabled:true,authorizeSending:true,signature:'Robot Factory\nsales@example.com',dailyLimit:25,firstDelayMinutes:0,...settings});
  if(result.status===200&&approveInitial&&settings.enabled!==false&&!f.snapshot.workspace.emailDelivery.sequences.length){const approval=await approve();if(approval.status!==200)throw new Error(JSON.stringify(approval.body));}
  return result;
 }

 const webhook=async(event,id='msg_'+randomUUID())=>{const raw=JSON.stringify(event),timestamp=String(Math.floor(clock.time/1000)),signature=createHmac('sha256',Buffer.from(client.cfg.webhookSecret.slice(6),'base64')).update(id+'.'+timestamp+'.'+raw).digest('base64');return f.delivery.publicFetch(new Request('https://sales.test/sales-email/webhook',{method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature},body:raw}));};
 async function run(){await f.delivery.processDue();await f.delivery.drain();await refresh();return f.snapshot.workspace.emailDelivery;}
 return {f,clock,client,configure,approve,refresh,webhook,run};
}
