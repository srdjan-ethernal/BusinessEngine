import {randomUUID,randomBytes} from 'node:crypto';
export function createMarketingStore({db,now=Date.now}){
 const statement=(sql,...values)=>db.prepare(sql).bind(...values);
 const current="id=? AND owner_id=? AND business_id=? AND stage=3 AND lease_token=? AND lease_expires>? AND status='running' AND EXISTS(SELECT 1 FROM jobs j WHERE j.owner_id=pmf_runs.owner_id AND j.business_id=pmf_runs.business_id AND j.stage=3 AND j.status='running' AND j.token=pmf_runs.job_token)";
 return {async save({runId,ownerId,businessId,leaseToken,ideaId,content,catalogue}){
   let saved=await statement('SELECT id FROM marketing_campaigns WHERE run_id=? AND owner_id=? AND business_id=? AND idea_id=?',runId,ownerId,businessId,ideaId).first();
   const id=saved?.id||randomUUID(),guard=[runId,ownerId,businessId,leaseToken,now()];
   const queries=[statement(`INSERT INTO marketing_campaigns(id,run_id,owner_id,business_id,idea_id,public_token,content_json,catalogue_json,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM pmf_runs WHERE ${current}) ON CONFLICT(run_id,idea_id) DO NOTHING`,id,runId,ownerId,businessId,ideaId,randomBytes(24).toString('base64url'),JSON.stringify(content),JSON.stringify(catalogue),now(),now(),...guard)];
   if(content.websiteMode==='existing'&&content.sourceWebsite)queries.push(statement(`INSERT INTO campaign_domains(campaign_id,mode,website_url) SELECT ?,'existing',? WHERE EXISTS(SELECT 1 FROM pmf_runs WHERE ${current}) ON CONFLICT(campaign_id) DO NOTHING`,id,content.sourceWebsite,...guard));
   for(const [index,post] of content.posts.entries())queries.push(statement(`INSERT INTO marketing_posts(id,campaign_id,ordinal,platform,content_json,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM pmf_runs WHERE ${current}) ON CONFLICT(campaign_id,ordinal) DO NOTHING`,randomUUID(),id,index,post.platform,JSON.stringify(post),now(),...guard));
   const results=await db.batch(queries);
   if(!saved&&!results[0].meta?.changes)throw new DOMException('Marketing preparation lost its worker lease.','AbortError');
   return {id,postCount:content.posts.length,websiteStatus:content.websiteMode==='existing'?'existing':'draft'};
 }};
}
