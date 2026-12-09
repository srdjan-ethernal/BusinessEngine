import {MarketingError,publicMediaUrl} from './postiz-client.mjs';
export const REGISTRAR_URL='https://api.porkbun.com/api/json/v3';
export function domainName(value){
 const name=String(value||'').trim().toLowerCase();
 if(name.length>253||! /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(name)||/\.(?:local|internal|localhost|test|invalid|example)$/.test(name))throw new MarketingError('Enter a public domain name, for example mybusiness.com.');
 return name;
}
export function existingWebsite(value){
 const text=String(value||'').trim(),url=publicMediaUrl(/^https?:\/\//i.test(text)?text:'https://'+text);
 if(!url)throw new MarketingError('Enter a public HTTPS website or domain.');
 domainName(new URL(url).hostname);return url;
}
export function domainSuggestions(brand){
 const words=String(brand||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]+/g)||['business'];
 const base=words.join('').slice(0,28)||'business',short=words.slice(0,2).join('').slice(0,24)||base;
 return [...new Set([base+'.com',base+'.net',base+'.org',short+'hq.com','get'+base+'.com','try'+base+'.com',base+'online.com',base+'hub.com',base+'works.com',base+'labs.com'])];
}
const cents=value=>typeof value==='string'&&/^\d+(?:\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):null;
export function createPorkbunClient({fetchImpl=fetch,timeoutMs=15000}={}){
 async function request(path,credentials,body={},idempotencyKey,method='POST'){
  let response,data;
  try{response=await fetchImpl(REGISTRAR_URL+path,{method,redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{'Content-Type':'application/json',...(credentials?{'X-API-Key':credentials.apiKey,'X-Secret-API-Key':credentials.secretKey}:{}),...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})});const text=await response.text();if(text.length>300000)throw new Error();data=JSON.parse(text);}catch{throw new MarketingError('The registrar did not confirm the request. Check the saved order before trying another purchase.',503);}
  if(!response.ok||data.status!=='SUCCESS')throw new MarketingError('Porkbun rejected the request'+(typeof data.code==='string'&&/^[A-Z_]{1,70}$/.test(data.code)?' ('+data.code+')':'')+'. Check account verification, API permissions, credit and domain availability.',502);
  return data;
 }
 return {baseUrl:REGISTRAR_URL,
  async connect(credentials){const data=await request('/ping',credentials);if(typeof data.account!=='string'||!data.account)throw new MarketingError('Porkbun did not identify the connected account.',502);return {account:data.account.slice(0,120),sandbox:data.sandbox===true||credentials.apiKey.startsWith('pk1_sb_')};},
  async check(names,credentials){
   const data=await request('/domain/checkDomain',credentials,{domains:names.map(domainName)});
   return names.map(domain=>{const item=data.domains?.[domain]?.response||data.domains?.[domain];const price=cents(item?.price),renewal=cents(item?.additional?.renewal?.price),years=item?.minDuration;
    return {domain,status:item?.avail==='yes'?'available':item?.avail==='no'?'taken':'unknown',premium:item?.premium!=='no',priceCents:price,renewalCents:renewal,years:Number.isInteger(years)&&years>=1&&years<=10?years:null,currency:'USD'};});
  },
  preview(credentials,domain,cost){return request('/domain/create/'+domainName(domain),credentials,{cost,agreeToTerms:'yes',whoisPrivacy:true,dryRun:true});},
  purchase(credentials,domain,cost,id){return request('/domain/create/'+domainName(domain),credentials,{cost,agreeToTerms:'yes',whoisPrivacy:true},id);},
  async disableRenewal(credentials,domain,id){await request('/domain/updateAutoRenew/'+domainName(domain),credentials,{status:'off'},id);const data=await request('/domain/get/'+domainName(domain),credentials,{},undefined,'GET');if(data.domain?.domain!==domain||data.domain.autoRenew!==0)throw new MarketingError('Check automatic renewal in Porkbun.',502);},
  async owned(credentials,domain){return request('/domain/get/'+domainName(domain),credentials,{},undefined,'GET');}
 };
}
