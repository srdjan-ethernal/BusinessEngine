import {randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {MarketingError} from './postiz-client.mjs';
import {createPorkbunClient,domainSuggestions,existingWebsite,REGISTRAR_URL} from './porkbun-client.mjs';

// Domain orders deliberately have no campaign foreign key: deleting generated
// assets does not undo a registration or erase its duplicate-purchase guard.
export function createDomainService({db,key,now=Date.now,client=createPorkbunClient(),mutate,campaign}){
 const st=(sql,...values)=>db.prepare(sql).bind(...values),one=(sql,...values)=>st(sql,...values).first(),all=async(sql,...values)=>(await st(sql,...values).all()).results||[];
 const fail=(message,status=422)=>{throw new MarketingError(message,status);};
 function seal(value,owner,business){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(REGISTRAR_URL+'\0'+owner+'\0'+business));const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),data].map(b=>b.toString('base64')).join('.');}
 function open(row){try{const [iv,tag,data]=row.secret_cipher.split('.').map(b=>Buffer.from(b,'base64')),cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(REGISTRAR_URL+'\0'+row.owner_id+'\0'+row.business_id));cipher.setAuthTag(tag);return JSON.parse(Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8'));}catch{fail('Restore the encryption key or reconnect Porkbun.',503);}}
 const connection=(owner,business)=>one('SELECT * FROM domain_connections WHERE owner_id=? AND business_id=?',owner,business);
 const orders=(owner,business)=>all('SELECT id,domain,campaign_id AS campaignId,account,sandbox,cost_cents AS costCents,years,status,remote_id AS remoteId,renewal_off AS renewalOff,message,created_at AS createdAt FROM domain_orders WHERE owner_id=? AND business_id=? ORDER BY created_at DESC',owner,business);
 async function snapshot(owner,business){const row=await connection(owner,business);return {provider:'Porkbun',connected:!!row,account:row?.account||null,sandbox:!!row?.sandbox,orders:await orders(owner,business)};}
 async function projectWebsite(c){const b=await one('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',c.owner_id,c.business_id);return b?JSON.parse(b.record_json).params.website||null:null;}
 async function settings(c){const website=await projectWebsite(c);if(website)return {mode:'existing',websiteUrl:website,quotes:[],fromProject:true};const row=await one('SELECT * FROM campaign_domains WHERE campaign_id=?',c.id);return row?{mode:row.mode,websiteUrl:row.website_url,budgetCents:row.budget_cents,checkedAt:row.checked_at,expiresAt:row.checked_at?row.checked_at+600000:null,quotes:JSON.parse(row.quotes_json)}:{mode:null,websiteUrl:null,quotes:[]};}
 async function save(c,body,mode,url,quotes=[],budget=0,checked=null){await mutate(c,body,'last_sync_at=last_sync_at',[],[st('INSERT INTO campaign_domains(campaign_id,mode,website_url,quotes_json,budget_cents,checked_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?) ON CONFLICT(campaign_id) DO UPDATE SET mode=excluded.mode,website_url=excluded.website_url,quotes_json=excluded.quotes_json,budget_cents=excluded.budget_cents,checked_at=excluded.checked_at',c.id,mode,url,JSON.stringify(quotes),budget,checked,c.id,c.operationToken)]);}
 async function connect(owner,business,body){
  const {apiKey,secretKey}=body;if(!/^pk1_[A-Za-z0-9_-]{5,200}$/.test(apiKey||'')||!/^sk1_[A-Za-z0-9_-]{5,200}$/.test(secretKey||''))fail('Enter both Porkbun API keys.');
  const credentials={apiKey,secretKey},identity=await client.connect(credentials);
  await st('INSERT INTO domain_connections(owner_id,business_id,secret_cipher,account,sandbox,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=?) ON CONFLICT(owner_id,business_id) DO UPDATE SET secret_cipher=excluded.secret_cipher,account=excluded.account,sandbox=excluded.sandbox,updated_at=excluded.updated_at',owner,business,seal(credentials,owner,business),identity.account,identity.sandbox?1:0,now(),owner,business).run();return {connected:true,account:identity.account,sandbox:identity.sandbox};
 }
 async function action(c,action,body){
  const row=await connection(c.owner_id,c.business_id);
  if(action==='domain-reconcile'){
   const order=await one('SELECT * FROM domain_orders WHERE id=? AND owner_id=? AND business_id=?',body.orderId,c.owner_id,c.business_id);
   if(!row||!order||row.account!==order.account||row.sandbox!==order.sandbox)fail('Connect the original registrar account to check this order.');
   const result=await client.owned(open(row),order.domain);
   if(result.domain?.domain!==order.domain||!!result.sandbox!==!!order.sandbox)fail('Ownership could not be confirmed. Check this order in Porkbun.');
   await st("UPDATE domain_orders SET status=?,renewal_off=?,message=?,updated_at=? WHERE id=?",order.sandbox?'sandbox':'registered',result.domain.autoRenew===0?1:0,order.sandbox?'Sandbox ownership confirmed; no real registration.':'Ownership confirmed in the registrar account. DNS and hosting setup are pending.',now(),order.id).run();return {saved:true};
  }
  const website=await projectWebsite(c);
  if(website&&['domain-search','domain-purchase','domain-existing'].includes(action))fail('This project uses its existing website. Change the website in project parameters before choosing another destination.');
  if(action==='domain-existing'){if(c.automation_enabled)fail('Pause the campaign before changing its website.');await save(c,body,'existing',existingWebsite(body.website));return {saved:true};}
  if(action==='domain-search'){
   if(c.automation_enabled)fail('Pause the campaign before changing its website.');
   if(!Number.isInteger(body.budgetCents)||body.budgetCents<100||body.budgetCents>10000)fail('Enter a total registration budget from 1 to 100 USD.');
   const names=domainSuggestions(JSON.parse(c.content_json).website.brandName),results=await client.check(names,row?open(row):null);
   const quotes=results.map(q=>({...q,id:randomUUID(),eligible:q.status==='available'&&!q.premium&&Number.isInteger(q.priceCents)&&q.priceCents>0&&Number.isInteger(q.renewalCents)&&Number.isInteger(q.years)&&q.priceCents*q.years<=body.budgetCents&&q.priceCents*q.years<=10000}));
   await save(c,body,'buy',null,quotes,body.budgetCents,now());return {saved:true};
  }
  if(action==='domain-purchase'){
   if(!row)fail('Connect your verified Porkbun account and add account credit first.');
   if(c.automation_enabled)fail('Pause the campaign before buying a domain.');
   if(body.expectedAccount!==row.account||body.expectedSandbox!==!!row.sandbox)fail('The registrar account changed. Refresh and review the purchase again.',409);
   const config=await settings(c),q=config.quotes.find(q=>q.id===body.quoteId);
   if(config.mode!=='buy'||!q?.eligible||now()>config.expiresAt)fail('The quote expired or cannot be purchased. Check availability again.');
   if(body.confirmed!==true||body.agreeToTerms!==true||body.confirmDomain!==q.domain)fail('Confirm the domain, displayed USD total, registration period and registrar terms.');
   if(await one('SELECT id FROM domain_orders WHERE domain=? AND sandbox=?',q.domain,row.sandbox))fail('An order already exists for this domain. Check its saved status; do not place another order.',409);
   const credentials=open(row),cost=q.priceCents*q.years,preview=await client.preview(credentials,q.domain,cost);
   if(preview.dryRun!==true||preview.wouldSucceed!==true||preview.domain!==q.domain||preview.cost!==cost||preview.duration!==q.years||preview.premium!==false||preview.available!=='available'||preview.sufficientFunds!==true||preview.withinMonthlySpendLimit===false)fail('The current price, availability, term or account balance does not match this quote. Check availability and review again.');
   const id=randomUUID();
   await mutate(c,body,'last_sync_at=last_sync_at',[],[st("INSERT INTO domain_orders(id,owner_id,business_id,domain,campaign_id,account,sandbox,cost_cents,years,status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?, 'pending',?,? WHERE EXISTS(SELECT 1 FROM marketing_campaigns WHERE id=? AND mutation_token=?)",id,c.owner_id,c.business_id,q.domain,c.id,row.account,row.sandbox,cost,q.years,now(),now(),c.id,c.operationToken)]);
   if(!await campaign(c.owner_id,c.business_id,c.id)){await st("UPDATE domain_orders SET status='uncertain',message='Campaign reset before dispatch. Check the registrar account.',updated_at=? WHERE id=?",now(),id).run();fail('Campaign changed. Check the saved domain order.',409);}
   try{
    const result=await client.purchase(credentials,q.domain,cost,id),sandbox=!!row.sandbox;
    if(result.dryRun||result.domain!==q.domain||result.cost!==cost||(!Number.isSafeInteger(result.orderId)||result.orderId<1)||!!result.sandbox!==sandbox)throw new Error();
    await st('UPDATE domain_orders SET status=?,remote_id=?,message=?,updated_at=? WHERE id=?',sandbox?'sandbox':'registered',String(result.orderId),sandbox?'Sandbox only: no real domain was registered.':'Registered. DNS and website hosting setup are pending.',now(),id).run();
    try{await client.disableRenewal(credentials,q.domain,id+'-renewal');await st('UPDATE domain_orders SET renewal_off=1 WHERE id=?',id).run();}catch{await st("UPDATE domain_orders SET message=message||' Check automatic renewal in Porkbun.' WHERE id=?",id).run();}
    return {saved:true};
   }catch{await st("UPDATE domain_orders SET status='uncertain',message='Registration was not confirmed. Check this order in Porkbun; no automatic repurchase will occur.',updated_at=? WHERE id=? AND status='pending'",now(),id).run();fail('Registration was not confirmed. Check the saved order and Porkbun account before continuing.',503);}
  }
  fail('Domain action not found.',404);
 }
 async function destination(c,fallback){const config=await settings(c);return config.mode==='existing'&&config.websiteUrl?config.websiteUrl:fallback;}
 return {snapshot,settings,connect,action,destination};
}
