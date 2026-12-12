import {createPostizGeneration} from './postiz-generation.mjs';
import {SOCIAL_PLATFORMS} from './marketing-spec.mjs';
export class MarketingError extends Error{constructor(message,status=422){super(message);this.status=status;}}
export function publicMediaUrl(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.href.length>4000||!u.hostname.includes('.')||/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(u.hostname)||u.hostname.startsWith('[')||/\.(?:local|internal|localhost)$/.test(u.hostname))return null;return u.href;}catch{return null;}
}
export function createPostizClient({baseUrl='https://api.postiz.com/public/v1',fetchImpl=fetch,timeoutMs=20000,mcpUrl,generationTimeoutMs=600000}={}){
 const base=new URL(baseUrl);if(!['https:','http:'].includes(base.protocol)||base.username||base.password||base.search||base.hash)throw new Error('Configure a valid operator-controlled POSTIZ_BASE_URL.');
 async function request(key,path,{method='GET',body,signal}={}){
   let response;try{response=await fetchImpl(base.href.replace(/\/$/,'')+path,{method,headers:{Authorization:key,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs)});}catch{throw new MarketingError('Postiz did not confirm the request. Check delivery in Postiz before retrying a post.',503);}
   if(!response.ok)throw Object.assign(new MarketingError([401,403].includes(response.status)?'Postiz rejected the connection. Reconnect the account.':response.status===429?'Postiz rate limit reached. The server will retry rejected posts later.':'Postiz could not complete the request. Check the connected account and media.',502),{httpStatus:response.status});
   let data;try{const text=await response.text();if(Buffer.byteLength(text)>1000000)throw new Error();data=JSON.parse(text);}catch{throw new MarketingError('Postiz returned an unrecognized response. Check delivery before retrying.',502);}
   return data;
 }
 return {baseUrl:base.href,...createPostizGeneration({baseUrl:base.href,mcpUrl,fetchImpl,timeoutMs:generationTimeoutMs}),
   async accounts(key,signal){const rows=await request(key,'/integrations',{signal});if(!Array.isArray(rows))throw new MarketingError('Postiz did not return connected accounts.',502);return rows.filter(row=>SOCIAL_PLATFORMS.includes(row.identifier?.replace('linkedin-page','linkedin').replace('instagram-standalone','instagram'))&&typeof row.id==='string'&&row.id.length<=200).slice(0,100).map(row=>({id:row.id,platform:row.identifier.replace('linkedin-page','linkedin').replace('instagram-standalone','instagram'),identifier:row.identifier,name:String(row.name||row.profile||row.id).slice(0,180),disabled:row.disabled!==false}));},
   async upload(key,url,signal){const data=await request(key,'/upload-from-url',{method:'POST',body:{url},signal});if(typeof data.id!=='string'||!publicMediaUrl(data.path)||data.status==='processing')throw new MarketingError('Media upload is not ready. Check the file in Postiz before publishing.',502);return {id:data.id,path:data.path};},
   async publish(key,{account,content,media,link,aiGenerated},signal){
     const settings={__type:account.identifier};
     if(account.platform==='x')Object.assign(settings,{who_can_reply_post:'everyone',made_with_ai:aiGenerated});
     if(account.platform==='linkedin')settings.post_as_images_carousel=false;
     if(account.platform==='instagram')Object.assign(settings,{post_type:'post',collaborators:[],made_with_ai:aiGenerated});
     if(account.platform==='youtube')Object.assign(settings,{title:content.title,type:'public',selfDeclaredMadeForKids:'no',thumbnail:null,tags:[],made_with_ai:aiGenerated});
     if(account.platform==='tiktok')Object.assign(settings,{title:content.title,privacy_level:'PUBLIC_TO_EVERYONE',duet:false,stitch:false,comment:true,autoAddMusic:'no',brand_content_toggle:false,brand_organic_toggle:true,video_made_with_ai:aiGenerated,content_posting_method:'DIRECT_POST'});
     const data=await request(key,'/posts',{method:'POST',body:{type:'now',date:new Date().toISOString(),shortLink:false,tags:[],posts:[{integration:{id:account.id},value:[{content:content.text+'\n\n'+link,image:media}],settings}]},signal});
     if(!Array.isArray(data)||data.length!==1||typeof data[0].postId!=='string'||data[0].postId.length<1||data[0].postId.length>200||data[0].integration!==account.id)throw new MarketingError('Postiz did not return an unambiguous post receipt. Check Postiz before retrying.',502);
     return {id:data[0].postId};
   },
   async posts(key,start,end,signal){const data=await request(key,'/posts?'+new URLSearchParams({startDate:new Date(start).toISOString(),endDate:new Date(end).toISOString()}),{signal});if(!Array.isArray(data?.posts))throw new MarketingError('Postiz did not return delivery status.',502);return data.posts.map(post=>({id:post.id,state:post.state,url:publicMediaUrl(post.releaseURL),accountId:post.integration?.id}));}
 };
}
