import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
export const validEmail=value=>typeof value==='string'&&value.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);
export class EmailDeliveryError extends Error{constructor(message,{uncertain=false,retryable=false,status=0}={}){super(message);this.uncertain=uncertain;this.retryable=retryable;this.httpStatus=status;}}
export function emailConfiguration(env={}){
 const from=(env.SALES_EMAIL_FROM||'').trim(),key=(env.RESEND_API_KEY||'').trim(),replyDomain=(env.SALES_EMAIL_REPLY_DOMAIN||'').trim().toLowerCase(),webhookSecret=(env.RESEND_WEBHOOK_SECRET||'').trim();let origin='';
 try{const url=new URL(env.PUBLIC_ORIGIN);if(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash)origin=url.origin;}catch{}
 const sender=from.match(/^(?:[^<>\r\n]{1,100} <)?([^<>\s]+@[^<>\s]+)>?$/)?.[1];
 const missing=[];if(!/^re_[A-Za-z0-9_-]{8,}$/.test(key))missing.push('RESEND_API_KEY');if(!validEmail(sender)||/[\r\n]/.test(from))missing.push('SALES_EMAIL_FROM');if(!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(replyDomain))missing.push('SALES_EMAIL_REPLY_DOMAIN');if(!/^whsec_[A-Za-z0-9+/=_-]{16,}$/.test(webhookSecret))missing.push('RESEND_WEBHOOK_SECRET');if(!origin)missing.push('PUBLIC_ORIGIN (HTTPS)');
 return {ready:!missing.length,reason:missing.length?'Configure '+missing.join(', ')+' on the server.':'',from,replyDomain,origin,webhookSecret,key,fingerprint:createHash('sha256').update(JSON.stringify([key,from,replyDomain,origin])).digest('hex')};
}
export function verifyResendWebhook(raw,headers,secret,now=Date.now()){
 const id=headers.get('svix-id')||'',stamp=headers.get('svix-timestamp')||'',signatures=headers.get('svix-signature')||'';
 if(!/^msg_[A-Za-z0-9_-]{1,100}$/.test(id)||!/^\d{10,12}$/.test(stamp)||Math.abs(now/1000-Number(stamp))>300||!/^whsec_/.test(secret))throw new Error('Invalid webhook signature');
 const expected=createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(id+'.'+stamp+'.'+raw).digest();
 if(!signatures.split(' ').some(s=>{if(!s.startsWith('v1,'))return false;const got=Buffer.from(s.slice(3),'base64');return got.length===expected.length&&timingSafeEqual(got,expected);} ))throw new Error('Invalid webhook signature');
 return {id,event:JSON.parse(raw)};
}
export function createResendClient({env={},fetchImpl=fetch,timeoutMs=20000}={}){
 return {configuration:()=>emailConfiguration(env),async send(payload,{idempotencyKey,signal}={}){
  const cfg=emailConfiguration(env);if(!cfg.ready)throw new EmailDeliveryError(cfg.reason);
  if(!/^[A-Za-z0-9_/-]{1,200}$/.test(idempotencyKey)||!Array.isArray(payload.to)||payload.to.length!==1||!validEmail(payload.to[0])||payload.from!==cfg.from||/[\r\n]/.test(payload.subject))throw new EmailDeliveryError('Invalid email delivery payload.');
  const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();const timer=setTimeout(abort,timeoutMs);
  try{
   if(controller.signal.aborted)throw new EmailDeliveryError('Email dispatch stopped before sending.');
   let response;try{response=await fetchImpl('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify(payload),redirect:'error',signal:controller.signal});}catch{throw new EmailDeliveryError('The email provider response is unknown. The same message can be retried within its deduplication window.',{uncertain:true,retryable:true});}
   const reader=response.body?.getReader();let raw='',size=0;if(reader){try{const chunks=[];while(true){const p=await reader.read();if(p.done)break;size+=p.value.byteLength;if(size>65536){await reader.cancel();throw new EmailDeliveryError('The email provider returned an oversized response.',{uncertain:true,retryable:true});}chunks.push(p.value);}raw=Buffer.concat(chunks).toString('utf8');}finally{reader.releaseLock();}}
   if(!response.ok)throw new EmailDeliveryError(response.status===429?'Resend rate or account quota limit reached.':response.status===401||response.status===403?'Resend rejected the configured key or sender domain.':'Resend rejected the email request.',{status:response.status,uncertain:response.status>=500||response.status===408||response.status===409,retryable:[408,409,429].includes(response.status)||response.status>=500});
   let data;try{data=JSON.parse(raw);}catch{throw new EmailDeliveryError('Resend accepted the request but returned an unreadable response.',{uncertain:true,retryable:true});}if(typeof data.id!=='string'||!/^[A-Za-z0-9_-]{10,100}$/.test(data.id))throw new EmailDeliveryError('Resend returned no usable email identifier.',{uncertain:true,retryable:true});return {id:data.id};
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }};
}
