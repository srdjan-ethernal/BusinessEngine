import {createHmac} from 'node:crypto';
export const normalizedEmail=value=>String(value||'').trim().toLowerCase();
export function createPublicFormSecurity({db,key,now=Date.now}){
 const st=(sql,...values)=>db.prepare(sql).bind(...values);
 const fingerprint=value=>createHmac('sha256',key).update(value).digest('hex');
 async function limit(address,campaign){
  const at=now(),window=Math.floor(at/60000);
  await st('DELETE FROM public_form_limits WHERE bucket IN (SELECT bucket FROM public_form_limits WHERE expires_at<=? LIMIT 100)',at).run();
  const buckets=[['ip:'+address,20],['campaign-ip:'+campaign+'\0'+address,5],['campaign:'+campaign,60]];
  try{
   await db.batch(buckets.map(([identity,ceiling])=>st('INSERT INTO public_form_limits(bucket,window,attempts,ceiling,expires_at) VALUES(?,?,1,?,?) ON CONFLICT(bucket) DO UPDATE SET window=excluded.window,attempts=CASE WHEN public_form_limits.window=excluded.window THEN public_form_limits.attempts+1 ELSE 1 END,ceiling=excluded.ceiling,expires_at=excluded.expires_at',fingerprint(identity),window,ceiling,(window+2)*60000)));
  }catch(error){
   if(!String(error.message).includes('public_form_capacity'))throw error;
   throw Object.assign(new Error('Please wait before sending another enquiry.'),{status:429});
  }
 }
 async function visit(campaign,address,userAgent,source){
  if(/bot|crawl|spider|headless|preview|facebookexternalhit|slurp|bingpreview/i.test(userAgent||''))return false;
  const day=new Date(now()).toISOString().slice(0,10),visitor=fingerprint(day+'\0'+campaign+'\0'+address+'\0'+String(userAgent||'').slice(0,300));
  const result=await st('INSERT OR IGNORE INTO marketing_visitors(campaign_id,day,visitor_hash,source) VALUES(?,?,?,?)',campaign,day,visitor,source).run();
  return !!result.meta?.changes;
 }
 return {limit,visit};
}
