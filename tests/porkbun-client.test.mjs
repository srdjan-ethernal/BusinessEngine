import test from 'node:test';
import assert from 'node:assert/strict';
import {createPorkbunClient,domainName,existingWebsite,domainSuggestions,REGISTRAR_URL} from '../server/porkbun-client.mjs';
test('business names create ten bounded suggestions and existing sites reject unsafe URLs',()=>{
 const suggestions=domainSuggestions('Robot Factory <script>');assert.equal(suggestions.length,10);assert.equal(new Set(suggestions).size,10);suggestions.forEach(domainName);
 assert.equal(existingWebsite('myrobots.com'),'https://myrobots.com/');
 for(const v of ['javascript:alert(1)','http://myrobots.com','https://127.0.0.1','https://user:pwd@myrobots.com','https://foo.local','https://[::1]'])assert.throws(()=>existingWebsite(v));
 for(const v of ['a.com/path','a.com:443','-a.com','a..com','a.test'])assert.throws(()=>domainName(v));
});
test('bulk checks distinguish missing results, unsupported premiums, exact cents and registration periods',async()=>{
 const calls=[],client=createPorkbunClient({fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({status:'SUCCESS',domains:{'robot.com':{avail:'yes',premium:'no',price:'9.73',minDuration:2,additional:{renewal:{price:'10.99'}}},'robot.net':{avail:'no',premium:'no',price:'9.00',minDuration:1}},unresolved:['robot.org']});}});
 const rows=await client.check(['robot.com','robot.net','robot.org']);assert.equal(calls.length,1);assert.equal(rows[0].priceCents,973);assert.equal(rows[0].renewalCents,1099);assert.equal(rows[0].years,2);assert.equal(rows[1].status,'taken');assert.equal(rows[2].status,'unknown');assert.equal(rows[2].priceCents,null);assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].url,REGISTRAR_URL+'/domain/checkDomain');
});
test('registration uses exact cents, prepaid credit and an idempotency key; errors never disclose secrets',async()=>{
 const calls=[],client=createPorkbunClient({fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({status:'SUCCESS',domain:'robot.com',cost:973,orderId:123});}}),credentials={apiKey:'pk1_private',secretKey:'sk1_private'};
 await client.purchase(credentials,'robot.com',973,'unique-order');const call=calls[0];assert.equal(call.options.headers['Idempotency-Key'],'unique-order');assert.equal(call.options.headers['X-Secret-API-Key'],credentials.secretKey);assert.deepEqual(JSON.parse(call.options.body),{cost:973,agreeToTerms:'yes',whoisPrivacy:true});assert.ok(!call.url.includes('private'));
 const broken=createPorkbunClient({fetchImpl:async()=>Response.json({status:'ERROR',message:'sk1_private',code:'BAD_PRICE'},{status:400})});await assert.rejects(broken.purchase(credentials,'robot.com',973,'x'),error=>error.message.includes('BAD_PRICE')&&!error.message.includes('sk1_private'));
});

test('renewal changes are confirmed from authoritative metadata using the documented GET endpoint',async()=>{
 const calls=[],credentials={apiKey:'pk1_mock',secretKey:'sk1_mock'},client=createPorkbunClient({fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json(options.method==='GET'?{status:'SUCCESS',domain:{domain:'robot.com',autoRenew:0}}:{status:'SUCCESS',results:{}});}});
 await client.disableRenewal(credentials,'robot.com','order-renewal');assert.equal(calls.length,2);assert.equal(calls[0].options.headers['Idempotency-Key'],'order-renewal');assert.equal(calls[1].url,REGISTRAR_URL+'/domain/get/robot.com');assert.equal(calls[1].options.method,'GET');assert.equal(calls[1].options.body,undefined);
});
