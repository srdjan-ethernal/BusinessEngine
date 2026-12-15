import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parseCrmCsv} from '../server/crm-imports.mjs';
import {fixture} from './fixtures/crm.mjs';
test('CRM isolates private relationships, children and exports; shared leads reserve atomically',async t=>{
 const f=fixture();t.after(async()=>{await f.crm.close();f.db.close();});await f.seed();await f.seed('other');
 const account=await f.add('account',{name:'Factory',website:'https://example.org'}),secret=await f.add('contact',{name:'Private Person',email:'private@example.org'},{accountId:account,visibility:'private'});
 const task=await f.add('task',{title:'Secret call',type:'call',notes:'private discussion'},{contactId:secret});await f.add('comment',{body:'private comment'},{parentId:task});
 assert.equal((await f.read('alice')).records.length,4);assert.equal((await f.read('bob')).records.length,1);assert.equal((await f.read('alice','other')).records.length,0);
 const exported=JSON.stringify((await f.call(f.scope+'/export','GET',undefined,'bob')).body);assert.ok(!exported.includes('private discussion'));assert.ok(!exported.includes('Private Person'));
 assert.equal((await f.save('records/'+secret,{data:{name:'Intruder'}},'bob')).status,404);
 const contact=await f.add('contact',{name:'Shared person'},{accountId:account});const revision=(await f.read()).revision;
 const results=await Promise.all(['alice','bob'].map(actor=>f.call(f.scope+'/contacts/'+contact+'/claim','POST',{requestId:randomUUID(),expectedRevision:revision},actor)));assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 assert.equal((await f.save('contacts/'+contact+'/stage',{stage:'sent',channel:'linkedin',message:'A personally reviewed invitation.'},'bob')).status,409);
 assert.equal((await f.save('contacts/'+contact+'/stage',{stage:'sent',channel:'linkedin',message:'A personally reviewed invitation.'})).status,201);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_email_outbox').first()).n,0);
});
test('pipeline creates explicit follow-up work and opt-outs stop drafts and enrichment',async t=>{
 const f=fixture({now:()=>Date.parse('2026-12-15T12:00Z')});t.after(async()=>{await f.crm.close();f.db.close();});await f.seed();const a=await f.add('account',{name:'Factory'}),c=await f.add('contact',{name:'Person'},{accountId:a});
 assert.equal((await f.save('contacts/'+c+'/stage',{stage:'follow_up_1',channel:'linkedin',message:'Follow up note'})).status,409);
 await f.save('contacts/'+c+'/stage',{stage:'accepted'});assert.equal((await f.read()).records.filter(r=>r.kind==='task').length,1);
 await f.save('contacts/'+c+'/stage',{stage:'accepted'});assert.equal((await f.read()).records.filter(r=>r.kind==='task').length,1);
 const contact=(await f.read()).records.find(r=>r.id===c);await f.save('records/'+c,{data:{...contact.data,optedOut:true}});
 assert.equal((await f.call(f.scope+'/draft/'+c)).status,409);assert.equal((await f.save('contacts/'+c+'/stage',{stage:'sent',channel:'email',message:'Forbidden email'})).status,409);
});
test('reviewed TeamCRM migration retains privacy, stages and unsubscribe state without activating work',async t=>{
 const f=fixture();t.after(async()=>{await f.crm.close();f.db.close();});await f.seed();
 const data={Projects:[{Id:5,Name:'Old robot project'}],TeamMembers:[{Id:7,Name:'Alice',Email:'alice@example.org',PasswordHash:'NEVER_IMPORT'}],Companies:[{Id:1,ProjectId:5,Name:'Old factory',Website:'https://example.org'}],Contacts:[{Id:2,ProjectId:5,CompanyId:1,Name:'Cold',OutreachStatus:8,StatusChangedAt:'2026-12-01'},{Id:3,ProjectId:5,CompanyId:1,Name:'Warm Secret',OwnerId:7,OutreachStatus:1}],Actions:[{Id:4,ProjectId:5,CompanyId:1,ContactId:3,Title:'Private follow-up',Type:3,Status:0}],ActionComments:[{Id:5,ActionId:4,Body:'Private comment'}],Subscribers:[{Id:8,ProjectId:5,Email:'old@example.org',Unsubscribed:false},{Id:9,ProjectId:5,Email:'no@example.org',Unsubscribed:true}],Posts:[{Id:10,ProjectId:5,Theme:'History',Body:'Original post',Channel:'LinkedIn',Status:'Posted',PostedAt:'2026-12-01',PostUrl:'https://linkedin.com/feed/update/test'}]};
 let p=await f.save('imports/preview',{sourceName:'teamcrm-live',data,projectId:5});assert.equal(p.status,201,JSON.stringify(p.body));assert.ok(p.body.result.preview.errors.length);assert.equal((await f.save('imports/'+p.body.result.id+'/commit',{})).status,409);
 p=await f.save('imports/preview',{sourceName:'teamcrm-live',data,projectId:5,ownershipMap:{7:'alice'}});assert.equal(p.status,201,JSON.stringify(p.body));assert.deepEqual(p.body.result.preview.errors,[]);
 const committed=await f.save('imports/'+p.body.result.id+'/commit',{});assert.equal(committed.status,201,JSON.stringify(committed.body));let s=await f.read();assert.equal(s.records.find(r=>r.data.name==='Cold').data.stage,'follow_up_1');assert.equal(s.records.find(r=>r.data.name==='Warm Secret').privateUserId,'alice');assert.equal(s.records.find(r=>r.data.email==='old@example.org').data.consent,'pending');assert.equal(s.records.find(r=>r.data.email==='no@example.org').data.consent,'unsubscribed');assert.equal((await f.call(f.scope+'/newsletter')).body.recipients.length,0);
 assert.ok(!JSON.stringify((await f.read('bob'))).includes('Private follow-up'));assert.ok(!JSON.stringify(s).includes('NEVER_IMPORT'));
 p=await f.save('imports/preview',{sourceName:'teamcrm-live',data,projectId:5,ownershipMap:{7:'alice'}});assert.equal(p.body.result.preview.newRecords,0);await f.save('imports/'+p.body.result.id+'/commit',{});assert.equal((await f.read()).records.length,s.records.length);
});
test('CSV connections handle LinkedIn preambles and remain private through preview and commit',async t=>{
 const f=fixture();t.after(async()=>{await f.crm.close();f.db.close();});await f.seed();const rows=parseCrmCsv('Notes:\nExported data\nFirst Name,Last Name,Company,Position,URL,Email Address\nAna,"Jones, PhD",Robots,CEO,https://linkedin.com/in/ana,ana@example.org\n');assert.equal(rows[0]['Last Name'],'Jones, PhD');
 const p=await f.save('imports/preview',{sourceName:'linkedin',format:'connections',data:rows});assert.equal(p.status,201,JSON.stringify(p.body));assert.deepEqual(p.body.result.preview.errors,[]);await f.save('imports/'+p.body.result.id+'/commit',{});assert.equal((await f.read()).records.filter(r=>r.kind==='contact')[0].privateUserId,'alice');assert.equal((await f.read('bob')).records.filter(r=>r.kind==='contact').length,0);
});
