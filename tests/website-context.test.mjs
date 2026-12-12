import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {fetchWebsitePage,publicWebsiteAddress,websiteText,createWebsiteResearch} from '../server/website-context.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
const html='<title>Inspection services</title><script>SECRET_SCRIPT</script><p>Supervised industrial inspection pilots for manufacturing teams.</p>';
function transport(responses,seen=[]){return (url,options,callback)=>{
 const req=new EventEmitter();req.destroy=error=>{if(error)req.emit('error',error);};
 req.end=()=>queueMicrotask(()=>{const data=responses.shift(),response=new PassThrough();seen.push({url:url.href,options});response.statusCode=data.status||200;response.headers={'content-type':'text/html',...data.headers};callback(response);if(!response.destroyed)response.end(data.html??html);});return req;
};}
const publicLookup=async()=>[{address:'93.184.216.34',family:4}];
test('website fetch rejects private/mixed DNS and unsafe schemes before any connection',async()=>{
 for(const address of ['127.0.0.1','10.0.0.8','169.254.169.254','100.64.0.1','192.168.0.1','172.31.0.4','::1','::ffff:127.0.0.1','fe80::1','2001:db8::1'])assert.equal(!!publicWebsiteAddress(address),false,address);
 for(const address of ['93.184.216.34','2606:4700:4700::1111'])assert.equal(publicWebsiteAddress(address),true);
 let connections=0;const request=()=>{connections++;throw Error('Should not connect');};
 for(const value of ['http://company.com','https://user:pass@company.com','https://company.com:8443','https://localhost'])await assert.rejects(fetchWebsitePage(value,{transport:request}));
 await assert.rejects(fetchWebsitePage('https://company.com',{lookup:async()=>[{address:'93.184.216.34',family:4},{address:'10.0.0.1',family:4}],transport:request}),/public Internet/);assert.equal(connections,0);
});
test('website requests pin validated DNS, recheck redirects, bound text and never execute page scripts',async()=>{
 const seen=[];let lookups=0;
 const result=await fetchWebsitePage('https://company.com',{lookup:async()=>{lookups++;return publicLookup();},transport:transport([{html}],seen)});
 assert.equal(lookups,1);const pinned=await new Promise((resolve,reject)=>seen[0].options.lookup('company.com',{},(error,address)=>error?reject(error):resolve(address)));assert.equal(pinned,'93.184.216.34');assert.equal(lookups,1);assert.equal(seen[0].options.agent,false);assert.equal(seen[0].options.headers['Accept-Encoding'],'identity');assert.match(websiteText(result.html),/Supervised/);assert.ok(!websiteText(result.html).includes('SECRET_SCRIPT'));
 const hops=[];await assert.rejects(fetchWebsitePage('https://company.com',{lookup:async host=>host==='internal.company.com'?[{address:'127.0.0.1',family:4}]:publicLookup(),transport:transport([{status:302,headers:{location:'https://internal.company.com'}}],hops)}),/public Internet/);assert.equal(hops.length,1);
 for(const response of [{headers:{'content-length':'300000'}},{headers:{'content-type':'application/json'}},{headers:{'content-encoding':'gzip'}},{html:'x'.repeat(262145)}])await assert.rejects(fetchWebsitePage('https://company.com',{lookup:publicLookup,transport:transport([response])}));
 const controller=new AbortController();controller.abort();await assert.rejects(fetchWebsitePage('https://company.com',{signal:controller.signal,lookup:publicLookup}),{name:'AbortError'});
});
async function fixture(t){const db=openSqliteDatabase(':memory:');t.after(()=>db.close());const website='https://company.com/';await db.prepare("INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES('owner','project',?,'token',1,1)").bind(JSON.stringify({params:{website}})).run();return {db,website};}
test('website evidence is bounded, cached per owner/project, survives resume, and cascades on deletion',async t=>{
 const {db,website}=await fixture(t),seen=[];
 const research=createWebsiteResearch({db,fetchPage:async url=>{seen.push(url);return {url,html:html+'<a href="/services">Services</a><a href="/about">About</a><a href="/pricing">Pricing</a><a href="https://other.com/contact">External</a><a href="/contact">Contact</a>'};}});
 const [a,b]=await Promise.all([research.get('owner','project',website),research.get('owner','project',website)]);assert.deepEqual(a,b);assert.equal(seen.length,4);assert.equal(a.pages.length,4);assert.ok(a.pages.every(page=>page.sha256.length===64&&page.text.length<=6000));
 await research.get('owner','project',website);assert.equal(seen.length,4);await assert.rejects(research.get('other','project',website),{name:'AbortError'});
 await db.prepare("DELETE FROM businesses WHERE owner_id='owner'").run();assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM website_contexts').first()).n,0);
});
test('unavailable websites record honest gaps and deleted/archived/changed projects cannot save late content',async t=>{
 const {db,website}=await fixture(t);const research=createWebsiteResearch({db,fetchPage:async()=>{throw Error('No public content');}}),snapshot=await research.get('owner','project',website);assert.equal(snapshot.status,'unavailable');assert.deepEqual(snapshot.pages,[]);assert.match(snapshot.gaps[0],/No website contents were inferred/);
 await db.prepare('DELETE FROM website_contexts').run();const late=createWebsiteResearch({db,fetchPage:async url=>{await db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',123)").run();return {url,html};}});await assert.rejects(late.get('owner','project',website),{name:'AbortError'});assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM website_contexts').first()).n,0);
});
