import {projectFunnelCount} from './project-parameters.mjs';
import {modelReadiness} from './forge-service.mjs';
import {marketingLaunchReadiness} from './marketing-readiness.mjs';
import {VISIBLE_MARKETING_FROM} from './marketing-state.mjs';
import {createMarketingMedia} from './marketing-media.mjs';
import {createHash,randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {createDomainService} from './domain-service.mjs';
import {SOCIAL_PLATFORMS,marketingSchema} from './marketing-spec.mjs';
import {validateSchema} from './openai-client.mjs';
import {createPostizClient,MarketingError,publicMediaUrl} from './postiz-client.mjs';
import {renderMarketingSite,renderEnquiryForm,siteResponse,escapeHtml} from './marketing-site.mjs';
import {createPublicFormSecurity,normalizedEmail} from './public-form-security.mjs';

// Public access is limited to individually published campaign tokens. The
// workspace, source documents, credentials and draft websites stay authenticated.
export function createMarketingService({db,key,env={},now=Date.now,client:injectedClient,registrarClient,forgePolicy=false}={}){
 if(!Buffer.isBuffer(key)||key.length!==32)throw new Error('A persistent 32-byte marketing encryption key is required.');
 const publicSecurity=createPublicFormSecurity({db,key,now});
 const client=injectedClient||createPostizClient({baseUrl:env.POSTIZ_BASE_URL||'https://api.postiz.com/public/v1',mcpUrl:env.POSTIZ_MCP_URL});
 const statement=(sql,...values)=>db.prepare(sql).bind(...values),one=(sql,...values)=>statement(sql,...values).first(),all=async(sql,...values)=>(await statement(sql,...values).all()).results||[];
 const visible=VISIBLE_MARKETING_FROM;
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const fail=(message,status=422)=>{throw new MarketingError(message,status);};
 const encodeSecret=(secret,owner,business)=>{const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(owner+'\0'+business+'\0'+client.baseUrl));const encrypted=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),encrypted].map(value=>value.toString('base64')).join('.');};
 const decodeSecret=row=>{try{const [iv,tag,data]=row.secret_cipher.split('.').map(value=>Buffer.from(value,'base64')),cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(row.owner_id+'\0'+row.business_id+'\0'+client.baseUrl));cipher.setAuthTag(tag);return Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8');}catch{fail('Restore the marketing encryption key or reconnect Postiz.',503);}};
 const getConnection=(owner,id)=>one('SELECT * FROM marketing_connections WHERE owner_id=? AND business_id=?',owner,id);
 const campaign=(owner,business,id)=>one('SELECT c.* '+visible+' AND c.owner_id=? AND c.business_id=? AND c.id=?',owner,business,id);
 const event=(campaignId,postId,type,details={})=>statement('INSERT INTO marketing_events(id,campaign_id,post_id,event,details_json,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=?)',randomUUID(),campaignId,postId,type,JSON.stringify(details),now(),campaignId).run();
 async function input(request){let text=await request.text();if(Buffer.byteLength(text)>40000)fail('Marketing settings are too large.',413);try{const value=JSON.parse(text||'{}');if(!value||Array.isArray(value)||typeof value!=='object')throw new Error();return value;}catch{fail('Enter valid marketing settings.',400);}}
 function sameOrigin(request){const url=new URL(request.url);if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')fail('Use this application to change marketing settings.',403);}
 function media(value){if(!Array.isArray(value)||value.length>1)fail('Attach one public HTTPS image or video URL per post.');return value.map(item=>{const url=publicMediaUrl(item.url);if(!url||!['image','video'].includes(item.type)||typeof item.aiGenerated!=='boolean')fail('Enter a public HTTPS media URL, its type and AI disclosure.');return {url,type:item.type,aiGenerated:item.aiGenerated};});}
 function readyMedia(platform,items){return !['instagram','tiktok','youtube'].includes(platform)||items.length===1&&(!['tiktok','youtube'].includes(platform)||items[0].type==='video');}
 async function verifyRevision(c,body){if(body.expectedRevision!==c.revision)fail('This campaign changed. Refresh before continuing.',409);}
 async function mutate(c,body,assign,values,extra=[]){await verifyRevision(c,body);const result=await db.batch([statement(`UPDATE marketing_campaigns SET ${assign},revision=revision+1,updated_at=?,mutation_token=? WHERE id=? AND revision=? AND EXISTS(SELECT 1 ${visible} AND c.id=?)`,...values,now(),c.operationToken,c.id,c.revision,c.id),...extra]);if(!result[0].meta?.changes)fail('This campaign changed. Refresh before continuing.',409);}
 const videoHash=post=>createHash('sha256').update(post.content_json+'\0'+post.media_json).digest('hex');
 async function campaignModelReview(c){
  const row=await one('SELECT version,data_json FROM forge_blueprints WHERE owner_id=? AND business_id=? ORDER BY version DESC LIMIT 1',c.owner_id,c.business_id),d=row?JSON.parse(row.data_json):null;
  const catalogue=JSON.parse(c.catalogue_json),v=d?.venture,expected=v?[['FORGE-PILOT',v.paidPilot.grossPriceEur,'paid pilot'],...v.annualTiers.map(t=>['FORGE-'+t.id.toUpperCase(),t.annualPriceEur,'annual subscription'])]:[];
  return {blueprintVersion:row?.version||null,profileSupported:JSON.parse(c.content_json).forgePolicyVersion===1,modelReady:modelReadiness(d),candidateMatches:!!d&&(d.candidateId==null||d.candidateId===c.idea_id),catalogueMatches:!!d&&catalogue.length===4&&expected.every(([sku,price,unit])=>catalogue.some(i=>i.sku===sku&&i.price===price&&i.unit===unit))};
 }
 async function approvedForgeCampaign(c){if(!forgePolicy)return true;const m=await campaignModelReview(c);return m.profileSupported&&m.modelReady&&m.candidateMatches&&m.catalogueMatches;}
 async function approvedVideo(post){if(!forgePolicy)return true;const media=JSON.parse(post.media_json);if(post.platform!=='linkedin'||media.length!==1||media[0].type!=='video'||String(JSON.parse(post.content_json).videoScript||'').length<80)return false;const r=await one('SELECT content_hash FROM forge_video_reviews WHERE post_id=?',post.id);return r?.content_hash===videoHash(post);}
 const generatedMedia=createMarketingMedia({db,client,now,getConnection,decodeSecret,campaign,mutate,event,visible});
 const domains=createDomainService({db,key,now,mutate,campaign,...(registrarClient?{client:registrarClient}:{})});
 async function existingSite(c){const d=await domains.settings(c);return d.mode==='existing'?d.websiteUrl:null;}
 async function websiteOrigins(c,website){
  const origins=[new URL(website).origin],cached=await one('SELECT snapshot_json FROM website_contexts WHERE owner_id=? AND business_id=? AND website_url=?',c.owner_id,c.business_id,website);
  const canonical=cached?JSON.parse(cached.snapshot_json).pages?.[0]?.url:null;
  if(canonical){const url=new URL(canonical);if(url.protocol==='https:'&&!origins.includes(url.origin))origins.push(url.origin);}
  return origins;
 }
 async function integration(c,origin){
  const website=await existingSite(c);if(!website)return null;
  const formUrl=origin+'/sites/'+c.public_token+'/enquiry',submitUrl=origin+'/sites/'+c.public_token+'/lead';
  const last=await one("SELECT MAX(created_at) AS last FROM marketing_leads WHERE campaign_id=? AND source='website'",c.id);
  const cached=await one('SELECT snapshot_json FROM website_contexts WHERE owner_id=? AND business_id=? AND website_url=?',c.owner_id,c.business_id,website);
  return {website,formUrl,submitUrl,allowedOrigin:new URL(website).origin,allowedOrigins:await websiteOrigins(c,website),secure:origin.startsWith('https://'),status:last?.last?'enquiries_received':'awaiting_installation',lastEnquiryAt:last?.last||null,websiteContext:cached?JSON.parse(cached.snapshot_json):null,
   embedCode:'<iframe src="'+escapeHtml(formUrl)+'" title="Business enquiry" width="100%" height="900" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" style="border:0"></iframe>',
   formCode:'<form action="'+escapeHtml(submitUrl)+'" method="post">\n<label>Name <input name="name" maxlength="120" required></label>\n<label>Company <input name="company" maxlength="160" required></label>\n<label>Email <input name="email" type="email" maxlength="254" required></label>\n<label>Message <textarea name="message" maxlength="3000" required></textarea></label>\n<label><input type="checkbox" name="consent" value="yes" required> I agree to have these details stored by this business so it can respond to my enquiry and send related follow-ups. I can stop follow-ups at any time.</label>\n<input name="company_website" tabindex="-1" autocomplete="off" style="display:none" aria-hidden="true">\n<input type="hidden" name="source" value="website">\n<button>Send enquiry</button>\n</form>'};
 }
 async function snapshot(owner,business,origin){
   const connection=await getConnection(owner,business),campaigns=await all('SELECT c.* '+visible+' AND c.owner_id=? AND c.business_id=? ORDER BY c.idea_id',owner,business);
   const result={registrar:await domains.snapshot(owner,business),connector:{provider:'postiz',baseUrl:client.baseUrl,connected:!!connection,accounts:connection?JSON.parse(connection.accounts_json):[],verifiedAt:connection?.updated_at||null,dashboardUrl:env.POSTIZ_DASHBOARD_URL||'https://platform.postiz.com'},forgePolicy,platforms:forgePolicy?['linkedin']:SOCIAL_PLATFORMS,campaigns:await Promise.all(campaigns.map(async c=>({integration:await integration(c,origin),domain:await domains.settings(c),id:c.id,ideaId:c.idea_id,revision:c.revision,content:JSON.parse(c.content_json),catalogue:JSON.parse(c.catalogue_json),publishedAt:c.published_at,publicUrl:c.published_at?origin+'/sites/'+c.public_token+'/':null,previewUrl:'/api/businesses/'+encodeURIComponent(business)+'/marketing/campaigns/'+c.id+'/preview',automationEnabled:!!c.automation_enabled,
     posts:await Promise.all((await all('SELECT * FROM marketing_posts WHERE campaign_id=? ORDER BY ordinal',c.id)).map(async post=>({generations:await generatedMedia.list(post),videoApproved:await approvedVideo(post),mediaApproved:await generatedMedia.canPublish(post),id:post.id,platform:post.platform,content:JSON.parse(post.content_json),media:JSON.parse(post.media_json),account:JSON.parse(post.account_json),scheduledAt:post.scheduled_at,status:post.status,remoteId:post.remote_id,remoteUrl:post.remote_url,lastError:post.last_error,attempts:post.attempts}))),
     metrics:{qualifiedLeads:Number((await one('SELECT COUNT(*) AS n FROM marketing_lead_reviews WHERE campaign_id=? AND qualified=1',c.id))?.n)||0,requests:Number((await one('SELECT SUM(requests) AS n FROM marketing_traffic WHERE campaign_id=?',c.id))?.n)||0,leads:Number((await one('SELECT COUNT(DISTINCT lower(trim(email))) AS n FROM marketing_leads WHERE campaign_id=?',c.id))?.n)||0},events:await all('SELECT event,details_json,created_at FROM marketing_events WHERE campaign_id=? ORDER BY created_at DESC LIMIT 30',c.id)
   })))};
   if(forgePolicy){
    const record=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',owner,business),archived=!!(record&&JSON.parse(record.record_json).archivedAt);
    for(let i=0;i<campaigns.length;i++)result.campaigns[i].launchReadiness=marketingLaunchReadiness({...result.campaigns[i],connection:result.connector,archived,model:await campaignModelReview(campaigns[i])});
   }
   return result;
 }
 async function handle(request,owner,business,suffix,actorId){
   if(!/^marketing(?:\/|$)/.test(suffix))return null;
   try{
     const url=new URL(request.url),method=request.method;
     if(!await one('SELECT id FROM businesses WHERE owner_id=? AND id=?',owner,business))fail('Business not found.',404);
     if(method==='GET'&&suffix==='marketing')return json(await snapshot(owner,business,url.origin));
     if(method!=='GET')sameOrigin(request);
     if(forgePolicy&&method==='POST'){const selected=/^marketing\/campaigns\/[^/]+\/posts\/([A-Za-z0-9-]+)/.exec(suffix);if(selected){const p=await one('SELECT p.platform FROM marketing_posts p JOIN marketing_campaigns c ON c.id=p.campaign_id WHERE p.id=? AND c.owner_id=? AND c.business_id=?',selected[1],owner,business);if(p&&p.platform!=='linkedin')fail('Historical posts on other networks are read-only. FORGE publishes LinkedIn explainer videos only.');}}
     const approval=/^marketing\/campaigns\/([A-Za-z0-9-]+)\/posts\/([A-Za-z0-9-]+)\/video-approve$/.exec(suffix);
     if(method==='POST'&&approval){const c=await campaign(owner,business,approval[1]);if(!c)fail('Campaign not found.',404);if(c.automation_enabled)fail('Pause the campaign before reviewing the explainer video.');const p=await one('SELECT * FROM marketing_posts WHERE campaign_id=? AND id=?',c.id,approval[2]);if(!p||p.platform!=='linkedin'||!['draft','failed','cancelled','scheduled'].includes(p.status))fail('Choose an editable LinkedIn post.');const body=await input(request),attached=JSON.parse(p.media_json);if(body.reviewed!==true||attached.length!==1||attached[0].type!=='video'||String(JSON.parse(p.content_json).videoScript||'').length<80||!await generatedMedia.canPublish(p))fail('Preview the explainer video, review its script and approve any generated media first.');c.operationToken=randomUUID();await mutate(c,body,'last_sync_at=last_sync_at',[],[statement('INSERT INTO forge_video_reviews(post_id,content_hash,actor_id,approved_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?) ON CONFLICT(post_id) DO UPDATE SET content_hash=excluded.content_hash,actor_id=excluded.actor_id,approved_at=excluded.approved_at',p.id,videoHash(p),actorId||owner,now(),c.id,c.operationToken)]);return json({ok:true});}
     const mediaResponse=await generatedMedia.handle(request,owner,business,suffix,input);if(mediaResponse)return mediaResponse;
     if(method==='POST'&&['marketing/connection','marketing/connection/refresh'].includes(suffix)){
       const body=await input(request),old=await getConnection(owner,business),secret=suffix.endsWith('/refresh')?(old?decodeSecret(old):''):body.apiKey;
       if(typeof secret!=='string'||secret.length<8||secret.length>1000||/[\r\n]/.test(secret))fail('Enter a Postiz API key.');
       const accounts=await client.accounts(secret);
       await statement('INSERT INTO marketing_connections(owner_id,business_id,secret_cipher,accounts_json,updated_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=?) ON CONFLICT(owner_id,business_id) DO UPDATE SET secret_cipher=excluded.secret_cipher,accounts_json=excluded.accounts_json,updated_at=excluded.updated_at',owner,business,encodeSecret(secret,owner,business),JSON.stringify(accounts),now(),owner,business).run();
       return json({connected:true,accounts});
     }
     if(method==='POST'&&suffix==='marketing/domain-connection')return json(await domains.connect(owner,business,await input(request)));
     if(method==='POST'&&suffix==='marketing/finalize')return await finalize(owner,business,await input(request));
     const review=suffix.match(/^marketing\/campaigns\/([A-Za-z0-9-]+)\/leads\/([A-Za-z0-9-]+)\/review$/);
     if(review&&method==='POST'){
       const c=await campaign(owner,business,review[1]);if(!c)fail('Campaign not found.',404);
       const body=await input(request);if(typeof body.qualified!=='boolean')fail('Choose whether this is a qualified enquiry.');
       const lead=await one('SELECT email FROM marketing_leads WHERE id=? AND campaign_id=?',review[2],c.id);if(!lead)fail('Enquiry not found.',404);
       c.operationToken=randomUUID();
       await mutate(c,body,'last_sync_at=last_sync_at',[],[statement("INSERT INTO marketing_lead_reviews(campaign_id,email,qualified,reviewed_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?) ON CONFLICT(campaign_id,email) DO UPDATE SET qualified=excluded.qualified,reviewed_at=excluded.reviewed_at",c.id,normalizedEmail(lead.email),body.qualified?1:0,now(),c.id,c.operationToken)]);
       await event(c.id,null,'enquiry_reviewed',{qualified:body.qualified});return json({ok:true});
     }
     const match=suffix.match(/^marketing\/campaigns\/([A-Za-z0-9-]+)(?:\/(preview|download|website|publish|unpublish|enable|pause|sync|leads|domain-existing|domain-search|domain-purchase|domain-reconcile|posts\/([A-Za-z0-9-]+)))?$/);
     if(!match)fail('Marketing action not found.',404);
     const c=await campaign(owner,business,match[1]);if(!c)fail('This marketing campaign is not available.',404);
     const action=match[2],content=JSON.parse(c.content_json),catalogue=JSON.parse(c.catalogue_json),existing=await existingSite(c);
     if(existing&&['preview','download','website','publish'].includes(action))fail('This project uses its existing website. Review improvement recommendations and install the enquiry form on that site.');
     if(method==='GET'&&['preview','download'].includes(action)){
       const response=siteResponse(renderMarketingSite({content,catalogue,preview:true,b2b:forgePolicy}),{preview:true});
       if(action==='download')response.headers.set('Content-Disposition','attachment; filename="BusinessEngine-website-'+c.idea_id+'.html"');return response;
     }
     if(method==='GET'&&action==='leads'){const leadId=new URL(request.url).searchParams.get('leadId');if(leadId&&!/^[A-Za-z0-9_-]{1,96}$/.test(leadId))fail('Choose a valid enquiry reference.');return json({leads:await all('SELECT l.id,l.name,l.email,l.message,l.source,l.created_at,r.qualified,r.reviewed_at FROM marketing_leads l LEFT JOIN marketing_lead_reviews r ON r.campaign_id=l.campaign_id AND r.email=lower(trim(l.email)) WHERE l.campaign_id=?'+(leadId?' AND l.id=?':'')+' ORDER BY l.created_at DESC LIMIT 200',c.id,...(leadId?[leadId]:[]))});}
     if(method!=='POST')fail('Marketing action not found.',404);
     const body=await input(request);await verifyRevision(c,body);c.operationToken=randomUUID();
     if(action?.startsWith('domain-')){return json(await domains.action(c,action,body));}
     if(action==='website'){
       if(c.published_at||c.automation_enabled)fail('Unpublish the generated website and pause the campaign before editing its copy.');
       const job=await one('SELECT status FROM jobs WHERE owner_id=? AND business_id=? AND stage=3',owner,business);
       if(job?.status!=='paused')fail('Marketing is finalized. Prepare Marketing again before changing its tested website.');
       if(Object.keys(body).some(key=>!['expectedRevision','website'].includes(key)))fail('Only website copy can be edited here. Catalogue prices come from the saved GTM strategy.');
       try{validateSchema(body.website,marketingSchema.properties.website);}catch{fail('Check all website fields, text lengths, benefits, process steps and FAQ answers.');}
       const updated={...content,website:body.website,websiteEdit:{source:'owner',updatedAt:now(),version:(content.websiteEdit?.version||0)+1}};
       if(Buffer.byteLength(JSON.stringify(updated))>70000)fail('Keep the website copy concise enough to save with the campaign.');
       await mutate(c,body,'content_json=?',[JSON.stringify(updated)]);await event(c.id,null,'website_draft_updated',{source:'owner',version:updated.websiteEdit.version});
     }else if(action==='publish'){if(!await approvedForgeCampaign(c))fail('Review the proprietary model and align this catalogue with the approved paid pilot and three annual tiers in Operating model.');await mutate(c,body,'published_at=COALESCE(published_at,?)',[now()]);await event(c.id,null,'website_published');}
     else if(action==='unpublish'||action==='pause'){
       await mutate(c,body,action==='unpublish'?'published_at=NULL,automation_enabled=0':'automation_enabled=0',[],[statement("UPDATE marketing_posts SET status='draft',updated_at=? WHERE campaign_id=? AND status='scheduled' AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",now(),c.id,c.id,c.operationToken)]);await event(c.id,null,action==='unpublish'?'website_unpublished':'automation_paused');
     }else if(action==='enable'){
       if(!await approvedForgeCampaign(c))fail('The campaign must use the current reviewed B2B model, paid pilot and three annual tiers.');
       if(!c.published_at&&!(await domains.settings(c)).websiteUrl)fail('Publish the generated website or save your existing website before enabling social automation.');
       if(body.approved!==true)fail('Review the posts and approve this campaign before enabling publishing.');
       const start=Date.parse(body.startAt);if(!Number.isFinite(start)||start<now()+30000||start>now()+90*86400000)fail('Choose a start time at least one minute from now and within 90 days.');
       const connection=await getConnection(owner,business);if(!connection)fail('Connect Postiz and your social accounts first.');
       const accounts=await client.accounts(decodeSecret(connection));
       if(!body.accounts||typeof body.accounts!=='object'||Array.isArray(body.accounts))fail('Choose the social accounts for this campaign.');
       if(forgePolicy&&Object.keys(body.accounts).some(p=>p!=='linkedin'))fail('FORGE marketing publishes only LinkedIn explainer-video posts.');
       const chosen=Object.entries(body.accounts).map(([platform,id])=>{const account=accounts.find(item=>item.id===id&&item.platform===platform&&!item.disabled);if(!account)fail('A selected social account is unavailable. Refresh connections.');return account;});
       if(!chosen.length)fail('Choose at least one connected social account.');
       const posts=await all("SELECT * FROM marketing_posts WHERE campaign_id=? AND status IN ('draft','failed','cancelled') ORDER BY ordinal",c.id),updates=[];
       for(const post of posts){const account=chosen.find(item=>item.platform===post.platform);if(!account||!readyMedia(post.platform,JSON.parse(post.media_json))||!await generatedMedia.canPublish(post)||!await approvedVideo(post))continue;const value=JSON.parse(post.content_json),date=start+(value.day-1)*86400000+(post.ordinal%6)*3600000;updates.push(statement("UPDATE marketing_posts SET status='scheduled',account_json=?,scheduled_at=?,last_error=NULL,updated_at=? WHERE id=? AND status IN ('draft','failed','cancelled') AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=? AND automation_enabled=1)",JSON.stringify(account),date,now(),post.id,c.id,c.operationToken));}
       if(!updates.length)fail('No posts are ready for the selected accounts. Attach image/video media where required and approve generated media before publishing.');
       const scheduledCount=updates.length;
       if(existing)updates.unshift(statement("INSERT INTO campaign_domains(campaign_id,mode,website_url) SELECT ?,'existing',? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?) ON CONFLICT(campaign_id) DO UPDATE SET mode='existing',website_url=excluded.website_url",c.id,existing,c.id,c.operationToken));
       await mutate(c,body,'automation_enabled=1',[],updates);await event(c.id,null,'automation_enabled',{scheduled:scheduledCount,platforms:chosen.map(item=>item.platform)});
     }else if(action==='sync'){await sync(c);}
     else if(action?.startsWith('posts/')){
       if(c.automation_enabled)fail('Pause the campaign before editing posts.');
       const post=await one('SELECT * FROM marketing_posts WHERE id=? AND campaign_id=?',match[3],c.id);if(!post)fail('Post not found.',404);
       if(!['draft','failed','cancelled','scheduled'].includes(post.status))fail('Submitted or uncertain posts cannot be edited or resent. Check their status in Postiz.');
       const value=JSON.parse(post.content_json),text=body.text,title=body.title;
       if(typeof text!=='string'||text.length<10||text.length>1800||post.platform==='x'&&[...text].length>230||typeof title!=='string'||title.length<2||title.length>90)fail('Check the post title and text length.');
       const attached=await generatedMedia.normalize(post,media(body.media||[]));value.text=text;value.title=title;if(body.videoScript!==undefined){if(typeof body.videoScript!=='string'||body.videoScript.length<80||body.videoScript.length>2500)fail('Enter a complete explainer script (80–2500 characters).');value.videoScript=body.videoScript;}
       await mutate(c,body,'automation_enabled=0',[],[statement("UPDATE marketing_posts SET content_json=?,media_json=?,status='draft',last_error=NULL,updated_at=? WHERE id=? AND campaign_id=? AND status IN ('draft','failed','cancelled','scheduled') AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",JSON.stringify(value),JSON.stringify(attached),now(),post.id,c.id,c.id,c.operationToken),statement("UPDATE marketing_media_jobs SET status='ready',approved_hash=NULL,approved_at=NULL,updated_at=? WHERE post_id=? AND status='approved' AND ?=1 AND EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",now(),post.id,post.content_json!==JSON.stringify(value)||post.media_json!==JSON.stringify(attached)?1:0,c.id,c.operationToken)]);
     }else fail('Marketing action not found.',404);
     return json({ok:true,...await snapshot(owner,business,url.origin)});
   }catch(error){return json({error:error instanceof MarketingError?error.message:'The marketing action could not finish. Refresh and try again.'},error instanceof MarketingError?error.status:500);}
 }
 async function finalize(owner,business,body){
   const businessRow=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',owner,business);if(!businessRow)fail('Business not found.',404);
   const saved=await one('SELECT ideas_json FROM stage_outputs WHERE owner_id=? AND business_id=? AND stage=3',owner,business),job=await one('SELECT * FROM jobs WHERE owner_id=? AND business_id=? AND stage=3',owner,business),meta=await one('SELECT metadata_json FROM stage_metadata WHERE owner_id=? AND business_id=? AND stage=3',owner,business);
   const metadata=JSON.parse(meta?.metadata_json||'{}');if(!saved||!metadata.marketingPrepared||job?.status!=='paused')fail('Prepare and test the marketing campaigns before finalizing.');
   const campaigns=await all('SELECT c.* '+visible+' AND c.owner_id=? AND c.business_id=?',owner,business),ideas=JSON.parse(saved.ideas_json);
   if(campaigns.length!==ideas.length)fail('A prepared marketing campaign is missing.');
   const measured=[];
   for(const c of campaigns){const traffic=Number((await one('SELECT SUM(requests) AS n FROM marketing_traffic WHERE campaign_id=?',c.id))?.n)||0,leads=Number((await one('SELECT COUNT(*) AS n FROM marketing_lead_reviews WHERE campaign_id=? AND qualified=1',c.id))?.n)||0,published=Number((await one("SELECT COUNT(*) AS n FROM marketing_posts WHERE campaign_id=? AND status='published'",c.id))?.n)||0;if(!traffic&&!published&&!leads)fail('Each candidate needs recorded website traffic or a confirmed published social post before finalization.');measured.push({id:c.idea_id,traffic,leads,rate:traffic?Math.min(1,leads/traffic):0});}
   const maxLeads=Math.max(1,...measured.map(item=>item.leads));
   for(const idea of ideas){const m=measured.find(item=>item.id===idea.id);idea.metricScore=Math.round(100*m.leads/maxLeads*10)/10;idea.marketingScore=Math.round((.4*idea.marketingAgentScore+.6*idea.metricScore)*10)/10;idea.visits=m.traffic;idea.replies=m.leads;idea.subscribers=0;idea.marketingMetrics={requests:m.traffic,enquiries:m.leads,source:'owner-qualified-enquiries',includesBots:true,rankingUsesVisits:false};}
   ideas.sort((a,b)=>b.marketingScore-a.marketingScore||a.id-b.id);const selected=ideas.slice(0,Math.max(1,(JSON.parse(businessRow.record_json).params.forgePolicyVersion===1?projectFunnelCount(JSON.parse(businessRow.record_json).params,4):Math.ceil(ideas.length/2)))).map(idea=>idea.id),mutation=randomUUID(),guard="EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND mutation_token=?)",args=[owner,business,mutation];
   metadata.marketingPrepared=false;metadata.marketingValidated=true;metadata.marketingFinalizedAt=new Date(now()).toISOString();
   const results=await db.batch([statement("UPDATE businesses SET revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=? AND EXISTS(SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=3 AND token=? AND status='paused')",mutation,now(),owner,business,body.expectedProjectRevision,owner,business,job.token),statement(`UPDATE stage_outputs SET ideas_json=?,selected_ids_json=? WHERE owner_id=? AND business_id=? AND stage=3 AND ${guard}`,JSON.stringify(ideas),JSON.stringify(selected),owner,business,...args),statement(`UPDATE stage_metadata SET metadata_json=? WHERE owner_id=? AND business_id=? AND stage=3 AND ${guard}`,JSON.stringify(metadata),owner,business,...args),statement(`UPDATE jobs SET status='complete',updated_at=? WHERE owner_id=? AND business_id=? AND stage=3 AND token=? AND ${guard}`,now(),owner,business,job.token,...args),statement(`UPDATE marketing_campaigns SET automation_enabled=0,revision=revision+1 WHERE owner_id=? AND business_id=? AND ${guard}`,owner,business,...args),statement(`UPDATE marketing_posts SET status='draft' WHERE status='scheduled' AND campaign_id IN (SELECT id FROM marketing_campaigns WHERE owner_id=? AND business_id=?) AND ${guard}`,owner,business,...args)]);
   if(!results[0].meta?.changes)fail('This business changed. Refresh before finalizing.',409);
   return json({ok:true,selectedIds:selected});
 }
 async function publicFetch(request,{address='unknown'}={}){
   const url=new URL(request.url),match=url.pathname.match(/^\/sites\/([A-Za-z0-9_-]{32})\/(lead|enquiry)?$/);if(!match)return new Response('Not found',{status:404});
   const c=await one('SELECT c.* '+visible+' AND c.public_token=?',match[1]);if(!c)return new Response('Not found',{status:404});
   const existing=await existingSite(c);
   if(!c.published_at&&!existing)return new Response('Not found',{status:404});
   const b=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',c.owner_id,c.business_id);
   if(!b||JSON.parse(b.record_json).archivedAt)return new Response('This business is paused.',{status:410});
   const allowedOrigins=existing?await websiteOrigins(c,existing):[];
   const source=existing?'website':S0(url.searchParams.get('utm_source'));
   const render=notice=>existing?siteResponse(renderEnquiryForm({brand:JSON.parse(c.content_json).website.brandName,token:c.public_token,website:existing,notice,b2b:forgePolicy}),{frameOrigins:allowedOrigins,preview:true}):siteResponse(renderMarketingSite({content:JSON.parse(c.content_json),catalogue:JSON.parse(c.catalogue_json),token:c.public_token,source,notice,b2b:forgePolicy}));
   if(['GET','HEAD'].includes(request.method)&&(!match[2]||match[2]==='enquiry'&&existing)){
     if(existing&&!match[2])return new Response(null,{status:302,headers:{Location:existing,'Cache-Control':'no-store'}});
     if(request.method==='GET'&&await publicSecurity.visit(c.id,address,request.headers.get('user-agent')||'',source))await statement('INSERT INTO marketing_traffic(campaign_id,day,source,requests) VALUES(?,?,?,1) ON CONFLICT(campaign_id,day,source) DO UPDATE SET requests=MIN(1000000,requests+1)',c.id,new Date(now()).toISOString().slice(0,10),source).run();
     return render('');
   }
   if(request.method!=='POST'||match[2]!=='lead')return new Response('Method not allowed',{status:405});
   try{
     const origin=request.headers.get('origin');
     if(existing&&allowedOrigins.includes(origin)){}else sameOrigin(request);
     const text=await request.text();if(Buffer.byteLength(text)>12000)fail('Enquiry too large.',413);
     const fields=new URLSearchParams(text),email=normalizedEmail(fields.get('email')),name=(fields.get('name')||'').trim(),company=(fields.get('company')||'').trim(),message=(company?'Company: '+company+'\n':'')+(fields.get('message')||'').trim();
     if(forgePolicy&&(company.length<2||company.length>160))fail('Enter your business company name.');
     if(fields.get('company_website'))return new Response('Enquiry received',{status:200});
     if(fields.get('consent')!=='yes'||name.length<1||name.length>120||message.length<1||message.length>3200||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.split('@').length!==2)fail('Enter your name, valid email, message and consent.');
     await publicSecurity.limit(address,c.id);
     const result=await statement("INSERT INTO marketing_leads(id,campaign_id,name,email,message,source,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 "+visible+" AND c.id=? AND c.revision=? AND (c.published_at IS NOT NULL OR ?=1)) AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0) AND NOT EXISTS(SELECT 1 FROM marketing_leads l WHERE l.campaign_id=? AND lower(trim(l.email))=?)",randomUUID(),c.id,name,email,message,existing?'website':S0(fields.get('source')),now(),c.id,c.revision,existing?1:0,c.owner_id,c.business_id,c.id,email).run();
     if(!result.meta?.changes&&!await one('SELECT id FROM marketing_leads WHERE campaign_id=? AND lower(trim(email))=?',c.id,email))fail('The campaign changed. Reload this form before submitting again.',409);
     return render('Thank you. Your enquiry has been saved for the business owner.');
   }catch(error){return new Response(error instanceof MarketingError?error.message:'The enquiry could not be saved.',{status:error.status||500,headers:{'Content-Type':'text/plain; charset=utf-8',...(error.status===429?{'Retry-After':'60'}:{})}});}
 }
 function S0(source){return SOCIAL_PLATFORMS.includes(source)?source:'direct';}
 async function sync(c){
   const connection=await getConnection(c.owner_id,c.business_id);if(!connection)fail('Connect Postiz first.');
   const posts=await client.posts(decodeSecret(connection),c.created_at-86400000,now()+40*86400000);
   const local=await all("SELECT * FROM marketing_posts WHERE campaign_id=? AND status IN ('submitted','published')",c.id);
   for(const post of local){const remote=posts.find(item=>item.id===post.remote_id&&item.accountId===JSON.parse(post.account_json).id);if(!remote)continue;const status=remote.state==='PUBLISHED'?'published':remote.state==='ERROR'?'failed':'submitted';await statement('UPDATE marketing_posts SET status=?,remote_url=?,last_error=?,updated_at=? WHERE id=? AND remote_id=?',status,remote.url||null,status==='failed'?'Postiz reports a delivery failure. Check its dashboard.':null,now(),post.id,post.remote_id).run();}
   await statement('UPDATE marketing_campaigns SET last_sync_at=? WHERE id=?',now(),c.id).run();await event(c.id,null,'delivery_status_refreshed');
 }
 let closed=false,lastDispatch=-Infinity;
 const controller=new AbortController();
 async function processDue(){
   if(closed)return;if(forgePolicy)await statement("UPDATE marketing_media_jobs SET status='cancelled',error='Legacy media request paused by FORGE LinkedIn explainer policy.',updated_at=? WHERE status='queued' AND EXISTS(SELECT 1 FROM marketing_posts p JOIN marketing_campaigns c ON c.id=p.campaign_id WHERE p.id=marketing_media_jobs.post_id AND (p.platform!='linkedin' OR marketing_media_jobs.kind!='video' OR COALESCE(json_extract(c.content_json,'$.forgePolicyVersion'),0)!=1))",now()).run();if(forgePolicy)await statement("UPDATE marketing_posts SET status='draft',last_error='Legacy channel paused: FORGE marketing uses LinkedIn explainer videos only.' WHERE platform!='linkedin' AND status='scheduled'").run();await generatedMedia.processDue();
   if(now()-lastDispatch<60000)return;lastDispatch=now();
   // An expired in-flight POST has an unknown delivery outcome. Never replay it.
   await statement("UPDATE marketing_posts SET status='uncertain',last_error='The worker stopped before delivery was confirmed. Check Postiz before resending.',claim_token='',lease_expires=0 WHERE status='publishing' AND lease_expires<=?",now()).run();
   // Selecting the post separately keeps publication visibility fencing reusable.
   const eligible=await all('SELECT c.* '+visible+" AND EXISTS(SELECT 1 FROM businesses b WHERE b.owner_id=c.owner_id AND b.id=c.business_id AND COALESCE(json_extract(b.record_json,'$.archivedAt'),0)=0) AND c.automation_enabled=1 AND (c.published_at IS NOT NULL OR EXISTS(SELECT 1 FROM campaign_domains d WHERE d.campaign_id=c.id AND d.mode='existing' AND d.website_url IS NOT NULL)) AND EXISTS(SELECT 1 FROM marketing_posts p WHERE p.campaign_id=c.id AND p.status='scheduled' AND p.scheduled_at<=?) ORDER BY c.updated_at LIMIT 1",now());
   const pending=await one('SELECT c.* '+visible+" AND EXISTS(SELECT 1 FROM businesses b WHERE b.owner_id=c.owner_id AND b.id=c.business_id AND COALESCE(json_extract(b.record_json,'$.archivedAt'),0)=0) AND c.last_sync_at<=? AND EXISTS(SELECT 1 FROM marketing_posts p WHERE p.campaign_id=c.id AND p.status='submitted') ORDER BY c.last_sync_at LIMIT 1",now()-1200000);
   if(pending){try{await sync(pending);}catch{await statement('UPDATE marketing_campaigns SET last_sync_at=? WHERE id=?',now(),pending.id).run();}}
   const c=eligible[0];if(!c)return;
   const post=await one("SELECT * FROM marketing_posts WHERE campaign_id=? AND status='scheduled' AND scheduled_at<=? ORDER BY scheduled_at,ordinal LIMIT 1",c.id,now());if(!post)return;
   if(!await generatedMedia.canPublish(post)||!await approvedVideo(post)||!await approvedForgeCampaign(c)){await statement("UPDATE marketing_posts SET status='draft',last_error='Review and approve generated media before scheduling this post.',updated_at=? WHERE id=? AND status='scheduled'",now(),post.id).run();return;}
   const claim=randomUUID(),acquired=await statement("UPDATE marketing_posts SET status='publishing',claim_token=?,lease_expires=?,attempts=attempts+1,updated_at=? WHERE id=? AND status='scheduled' AND EXISTS(SELECT 1 "+visible+" AND c.id=? AND c.automation_enabled=1 AND (c.published_at IS NOT NULL OR EXISTS(SELECT 1 FROM campaign_domains d WHERE d.campaign_id=c.id AND d.mode='existing' AND d.website_url IS NOT NULL)))",claim,now()+120000,now(),post.id,c.id).run();if(!acquired.meta?.changes)return;
   let sending=false;
   try{
     const connection=await getConnection(c.owner_id,c.business_id);if(!connection)fail('Reconnect Postiz before publishing.');
     const secret=decodeSecret(connection),account=JSON.parse(post.account_json),attached=JSON.parse(post.media_json),content=JSON.parse(post.content_json);
     if(!account.id||account.platform!==post.platform||!readyMedia(post.platform,attached))fail('The selected account or media is not ready.');
     const uploaded=[];for(const item of attached)uploaded.push(await client.upload(secret,item.url,controller.signal));
     if(!await campaign(c.owner_id,c.business_id,c.id)||!await one("SELECT c.id FROM marketing_campaigns c WHERE c.id=? AND c.automation_enabled=1 AND (c.published_at IS NOT NULL OR EXISTS(SELECT 1 FROM campaign_domains d WHERE d.campaign_id=c.id AND d.mode='existing' AND d.website_url IS NOT NULL))",c.id))throw new MarketingError('Campaign was paused before dispatch.');
     const latestPost=await one('SELECT * FROM marketing_posts WHERE id=? AND claim_token=?',post.id,claim);if(!latestPost||latestPost.content_json!==post.content_json||latestPost.media_json!==post.media_json||!await generatedMedia.canPublish(latestPost)||!await approvedVideo(latestPost)||!await approvedForgeCampaign(c))fail('Post media changed or requires a new approval.');
     const origin=env.PUBLIC_ORIGIN;if(!origin||!/^https:\/\//.test(origin))fail('Configure the public HTTPS website origin before social publishing.');
     sending=true;await event(c.id,post.id,'post_dispatch_started',{platform:post.platform});
     const result=await client.publish(secret,{account,content,media:uploaded,link:await domains.destination(c,origin.replace(/\/$/,'')+'/sites/'+c.public_token+'/?utm_source='+post.platform),aiGenerated:attached.some(item=>item.aiGenerated)},controller.signal);
     await statement("UPDATE marketing_posts SET status='submitted',remote_id=?,claim_token='',lease_expires=0,last_error=NULL,updated_at=? WHERE id=? AND claim_token=?",result.id,now(),post.id,claim).run();await event(c.id,post.id,'post_submitted',{platform:post.platform,remoteId:result.id});
   }catch(error){
     const rejected=Number.isInteger(error.httpStatus)&&error.httpStatus>=400&&error.httpStatus<500,retry=rejected&&error.httpStatus===429&&post.attempts<3,status=retry?'scheduled':sending&&!rejected?'uncertain':'failed',message=error instanceof MarketingError?error.message:'Publishing could not be confirmed. Check Postiz before retrying.';
     await statement("UPDATE marketing_posts SET status=?,scheduled_at=CASE WHEN ? THEN ? ELSE scheduled_at END,last_error=?,claim_token='',lease_expires=0,updated_at=? WHERE id=? AND claim_token=?",status,retry?1:0,now()+1200000,message,now(),post.id,claim).run();await event(c.id,post.id,'post_'+status,{platform:post.platform,message});
   }
 }
 async function readiness(owner,business){
  const row=await getConnection(owner,business);let connected=!!row,accounts=[];
  if(row)try{decodeSecret(row);accounts=JSON.parse(row.accounts_json);}catch{connected=false;}
  const project=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',owner,business),initialWebsite=project?JSON.parse(project.record_json).params.website:null;
  const campaigns=(await all('SELECT c.id,c.idea_id,d.website_url,d.mode '+visible.replace(' WHERE ', ' LEFT JOIN campaign_domains d ON d.campaign_id=c.id WHERE ')+' AND c.owner_id=? AND c.business_id=?',owner,business)).map(c=>({id:c.id,ideaId:c.idea_id,existingWebsite:!!initialWebsite||c.mode==='existing'&&!!c.website_url}));
  return {connected,accountCount:connected&&Array.isArray(accounts)?accounts.filter(a=>a.disabled===false).length:0,verifiedAt:row?.updated_at||null,imageEnabled:typeof client.generateImage==='function',videoEnabled:typeof client.generateVideo==='function',campaigns};
 }
 return {readiness,handle,publicFetch,processDue,drain:()=>generatedMedia.drain(),async close(){closed=true;controller.abort();await generatedMedia.close();}};
}
