import {mediaBudgetGuard} from './project-budget.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {MarketingError,publicMediaUrl} from './postiz-client.mjs';
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const postHash=(post,media=JSON.parse(post.media_json))=>hash(post.content_json+'\0'+JSON.stringify(media));
const editable=post=>['draft','failed','cancelled','scheduled'].includes(post.status);
const fail=(message,status=422)=>{throw new MarketingError(message,status);};
export function createMarketingMedia({db,client,now=Date.now,getConnection,decodeSecret,campaign,mutate,event,visible}){
 const st=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>st(sql,...args).first(),all=async(sql,...args)=>(await st(sql,...args).all()).results||[];
 const active=new Map();let closed=false;
 const connectionHash=row=>hash([client.baseUrl,client.generationScope||'',row?decodeSecret(row):'']);
 const metadata=row=>({id:row.id,postId:row.post_id,kind:row.kind,version:row.version,status:row.status,input:JSON.parse(row.input_json),url:row.media_url||null,error:row.error||null,createdAt:row.created_at,updatedAt:row.updated_at,approvedAt:row.approved_at||null});
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}});
 async function activeCampaign(owner,business,id){const c=await campaign(owner,business,id),b=c?await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',owner,business):null;return b&&!JSON.parse(b.record_json).archivedAt?c:null;}
 async function writable(c,post){if(!await activeCampaign(c.owner_id,c.business_id,c.id))fail('This campaign is no longer active.',409);if(c.automation_enabled)fail('Pause the campaign before generating or approving media.');if(!editable(post))fail('Submitted, published or uncertain posts cannot receive replacement media.');}
 const fingerprint=(job,post)=>hash([job.id,job.status,job.media_id,job.media_url,post.content_json,post.media_json]);
 async function list(post){return (await all('SELECT * FROM marketing_media_jobs WHERE post_id=? ORDER BY version DESC LIMIT 10',post.id)).map(metadata);}
 async function canPublish(post){
  const latest=await one('SELECT status FROM marketing_media_jobs WHERE post_id=? ORDER BY version DESC LIMIT 1',post.id);
  if(latest&&!['approved','rejected','cancelled'].includes(latest.status))return false;
  for(const item of JSON.parse(post.media_json)){
   if(!item.generationId)continue;
   const job=await one('SELECT * FROM marketing_media_jobs WHERE id=? AND post_id=?',item.generationId,post.id);
   if(!job||job.status!=='approved'||job.media_url!==item.url||job.kind!==item.type||item.aiGenerated!==true||job.approved_hash!==postHash(post))return false;
  }return true;
 }
 async function normalize(post,items){
  const result=[];for(const item of items){const job=await one('SELECT id FROM marketing_media_jobs WHERE post_id=? AND media_url=? AND kind=? ORDER BY version DESC LIMIT 1',post.id,item.url,item.type);result.push(job?{...item,aiGenerated:true,generationId:job.id}:item);}return result;
 }
 async function handle(request,owner,business,suffix,input){
  const match=suffix.match(/^marketing\/campaigns\/([A-Za-z0-9-]+)\/posts\/([A-Za-z0-9-]+)\/media(?:\/(generate|([A-Za-z0-9-]+)\/(review|approve|reject)))?$/);if(!match)return null;
  const c=await campaign(owner,business,match[1]);if(!c)fail('Campaign not found.',404);
  const post=await one('SELECT * FROM marketing_posts WHERE id=? AND campaign_id=?',match[2],c.id);if(!post)fail('Post not found.',404);
  if(request.method==='GET'&&!match[3])return json({generations:await list(post)});
  const job=match[4]?await one('SELECT * FROM marketing_media_jobs WHERE id=? AND post_id=? AND campaign_id=?',match[4],post.id,c.id):null;
  if(match[4]&&!job)fail('Media generation not found.',404);
  if(request.method==='GET'&&match[5]==='review')return json({generation:metadata(job),post:{id:post.id,...JSON.parse(post.content_json)},fingerprint:fingerprint(job,post)});
  if(request.method!=='POST')fail('Media action not found.',404);
  const body=await input(request);await writable(c,post);
  if(match[3]==='generate'){
   if(!['image','video'].includes(body.kind)||typeof body.prompt!=='string'||body.prompt.trim().length<10||body.prompt.length>6000||!['vertical','horizontal'].includes(body.orientation||'vertical'))fail('Choose an image or video, orientation and a prompt of 10–6,000 characters.');
   if(body.kind==='image'&&['tiktok','youtube'].includes(post.platform))fail('This network requires video. Generate a video for this post instead.');
   if(body.useCredits!==true)fail('Confirm that generating this version may use Postiz credits.');
   if(typeof body.requestId!=='string'||!/^[-a-zA-Z0-9_]{20,96}$/.test(body.requestId))fail('A generation request identifier is required.');
   const values={kind:body.kind,prompt:body.prompt.trim(),orientation:body.kind==='video'?(body.orientation||'vertical'):null,generator:body.kind==='video'?'veo3':'postiz-image'},encoded=JSON.stringify(values),digest=hash(encoded);
   const prior=await one('SELECT * FROM marketing_media_jobs WHERE id=?',body.requestId);if(prior){if(prior.post_id!==post.id||prior.campaign_id!==c.id||prior.input_hash!==digest)fail('This request identifier is already used.',409);return json({generation:metadata(prior)},202);}
   if(!client[body.kind==='image'?'generateImage':'generateVideo'])fail('Media generation is unavailable on this Postiz connector.');
   const connection=await getConnection(owner,business);if(!connection)fail('Connect Postiz before generating media.');
   if(await one("SELECT id FROM marketing_media_jobs WHERE post_id=? AND status IN ('queued','running')",post.id))fail('This post already has a generation in progress. Wait for it to finish.',409);
   const budget=mediaBudgetGuard(owner,business);if(!await one(`SELECT 1 WHERE ${budget.sql}`,...budget.args))fail('Project media request cap reached. Review Usage and limits.');
   c.operationToken=randomUUID();await mutate(c,body,'last_sync_at=last_sync_at',[],[
    st(`INSERT INTO marketing_media_jobs(id,post_id,campaign_id,kind,version,status,input_json,input_hash,connection_hash,content_hash,created_at,updated_at) SELECT ?,?,?,?,COALESCE((SELECT MAX(version)+1 FROM marketing_media_jobs WHERE post_id=?),1),'queued',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?) AND ${budget.sql}`,body.requestId,post.id,c.id,body.kind,post.id,encoded,digest,connectionHash(connection),postHash(post),now(),now(),c.id,c.operationToken,...budget.args),
    st("UPDATE marketing_posts SET status='draft',updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?) AND EXISTS(SELECT 1 FROM marketing_media_jobs WHERE id=?)",now(),post.id,c.id,c.operationToken,body.requestId)
   ]);if(!await one('SELECT id FROM marketing_media_jobs WHERE id=?',body.requestId))fail('Project media request cap reached. Refresh the campaign and review Usage and limits.',409);await event(c.id,post.id,'media_generation_requested',{generationId:body.requestId,kind:body.kind});return json({generation:metadata(await one('SELECT * FROM marketing_media_jobs WHERE id=?',body.requestId))},202);
  }
  if(!job)fail('Media generation not found.',404);
  if(match[5]==='approve'){
   if(job.status!=='ready'||!publicMediaUrl(job.media_url))fail('Only a completed media result can be approved.');
   if(body.reviewed!==true||body.fingerprint!==fingerprint(job,post))fail('Review this exact media result and current post before approving it.',409);
   const latest=await one('SELECT id FROM marketing_media_jobs WHERE post_id=? ORDER BY version DESC LIMIT 1',post.id);if(latest?.id!==job.id)fail('Review the latest generation for this post.',409);
   const attached=[{url:job.media_url,type:job.kind,aiGenerated:true,generationId:job.id}];
   const budget=mediaBudgetGuard(owner,business);if(!await one(`SELECT 1 WHERE ${budget.sql}`,...budget.args))fail('Project media request cap reached. Review Usage and limits.');
   c.operationToken=randomUUID();await mutate(c,body,'last_sync_at=last_sync_at',[],[
    st("UPDATE marketing_media_jobs SET status='approved',approved_hash=?,approved_at=?,updated_at=? WHERE id=? AND status='ready' AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",postHash(post,attached),now(),now(),job.id,c.id,c.operationToken),
    st("UPDATE marketing_posts SET media_json=?,status='draft',updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",JSON.stringify(attached),now(),post.id,c.id,c.operationToken)
   ]);await event(c.id,post.id,'generated_media_approved',{generationId:job.id,kind:job.kind});return json({ok:true});
  }
  if(match[5]==='reject'){
   const budget=mediaBudgetGuard(owner,business);if(!await one(`SELECT 1 WHERE ${budget.sql}`,...budget.args))fail('Project media request cap reached. Review Usage and limits.');
   c.operationToken=randomUUID();await mutate(c,body,'last_sync_at=last_sync_at',[],[st("UPDATE marketing_media_jobs SET status='rejected',lease_token='',lease_expires=0,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",now(),job.id,c.id,c.operationToken),st("UPDATE marketing_posts SET media_json='[]',status='draft',updated_at=? WHERE id=? AND json_extract(media_json,'$[0].generationId')=? AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",now(),post.id,job.id,c.id,c.operationToken)]);active.get(job.id)?.controller.abort();await event(c.id,post.id,'generated_media_rejected',{generationId:job.id});return json({ok:true});
  }fail('Media action not found.',404);
 }
 async function valid(job){const c=await one('SELECT * FROM marketing_campaigns WHERE id=?',job.campaign_id);if(!c||!await activeCampaign(c.owner_id,c.business_id,c.id))return null;const post=await one('SELECT * FROM marketing_posts WHERE id=? AND campaign_id=?',job.post_id,c.id);if(!post||!editable(post))return null;return {c,post};}
 async function run(job,controller,lease){
  let sent=false;
  try{
   const current=await valid(job);if(!current)throw new DOMException('Campaign stopped.','AbortError');
   const connection=await getConnection(current.c.owner_id,current.c.business_id);if(!connection||connectionHash(connection)!==job.connection_hash)fail('Postiz connection changed. Request a new version after reconnecting.');
   const secret=decodeSecret(connection),values=JSON.parse(job.input_json);
   if(!await one("SELECT id FROM marketing_media_jobs WHERE id=? AND status='running' AND lease_token=?",job.id,lease))throw new DOMException('Generation stopped.','AbortError');
   const budget=mediaBudgetGuard(current.c.owner_id,current.c.business_id,false);if(!await one(`SELECT 1 WHERE ${budget.sql}`,...budget.args))fail('Project media cap changed before dispatch. Review Usage and limits.');
   controller.signal.throwIfAborted();sent=true;await event(job.campaign_id,job.post_id,'media_generation_started',{generationId:job.id,kind:job.kind});
   const result=await client[job.kind==='image'?'generateImage':'generateVideo'](secret,values,controller.signal,async()=>{controller.signal.throwIfAborted();if(!await one(`SELECT 1 WHERE ${budget.sql}`,...budget.args))fail('Project media cap changed before provider dispatch. Review Usage and limits.');const current=await valid(job),connection=current?await getConnection(current.c.owner_id,current.c.business_id):null;if(!current||connectionHash(connection)!==job.connection_hash||!await one("SELECT id FROM marketing_media_jobs WHERE id=? AND status='running' AND lease_token=?",job.id,lease))throw new DOMException('Generation stopped before provider dispatch.','AbortError');});
   if(!result?.id||!publicMediaUrl(result.url))throw new Error('Unconfirmed result');
   const latest=await valid(job),connectionNow=latest?await getConnection(latest.c.owner_id,latest.c.business_id):null;
   if(!latest||connectionHash(connectionNow)!==job.connection_hash)throw new DOMException('Campaign or connection changed.','AbortError');
   const saved=await st("UPDATE marketing_media_jobs SET status='ready',media_id=?,media_url=?,error=NULL,lease_token='',lease_expires=0,updated_at=? WHERE id=? AND status='running' AND lease_token=? AND campaign_id IN (SELECT c.id "+visible+" AND EXISTS(SELECT 1 FROM businesses b WHERE b.owner_id=c.owner_id AND b.id=c.business_id AND COALESCE(json_extract(b.record_json,'$.archivedAt'),0)=0))",result.id,publicMediaUrl(result.url),now(),job.id,lease).run();
   if(saved.meta?.changes)await event(job.campaign_id,job.post_id,'generated_media_ready',{generationId:job.id,kind:job.kind});
  }catch(error){
   const status=sent&&!error.confirmed?'uncertain':'failed',message=error instanceof MarketingError?error.message:sent?'Postiz may have used a credit, but the result was not confirmed. Check its media library before generating again.':'The campaign stopped before generation. Request another version when ready.';
   await st("UPDATE marketing_media_jobs SET status=?,error=?,lease_token='',lease_expires=0,updated_at=? WHERE id=? AND status='running' AND lease_token=?",status,message,now(),job.id,lease).run();
   await event(job.campaign_id,job.post_id,'media_generation_'+status,{generationId:job.id,kind:job.kind});
  }
 }
 async function processDue(){
  if(closed)return;
  await st("UPDATE marketing_media_jobs SET status='uncertain',error='The worker stopped before generation was confirmed. Check the Postiz media library before generating again.',lease_token='',lease_expires=0,updated_at=? WHERE status='running' AND lease_expires<=?",now(),now()).run();
  for(const job of await all("SELECT * FROM marketing_media_jobs WHERE status='queued' ORDER BY created_at,id LIMIT 10")){
   if(active.size>=2)break;
   if(!await valid(job)){await st("UPDATE marketing_media_jobs SET status='cancelled',updated_at=? WHERE id=? AND status='queued'",now(),job.id).run();continue;}
   const lease=randomUUID(),changed=await st("UPDATE marketing_media_jobs SET status='running',lease_token=?,lease_expires=?,updated_at=? WHERE id=? AND status='queued'",lease,now()+900000,now(),job.id).run();if(!changed.meta?.changes)continue;
   const controller=new AbortController(),timer=setInterval(async()=>{try{if(!await valid(job)||!await one("SELECT id FROM marketing_media_jobs WHERE id=? AND status='running' AND lease_token=?",job.id,lease))controller.abort();}catch{controller.abort();}},5000);timer.unref?.();
   const entry={controller,promise:null};active.set(job.id,entry);entry.promise=run(job,controller,lease).catch(()=>{}).finally(()=>{clearInterval(timer);active.delete(job.id);});
  }
 }
 return {handle,list,canPublish,normalize,processDue,async drain(){await Promise.all([...active.values()].map(entry=>entry.promise));},async close(){closed=true;for(const entry of active.values())entry.controller.abort();await Promise.all([...active.values()].map(entry=>entry.promise));}};
}
