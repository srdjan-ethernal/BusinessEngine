const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

class Node {
  constructor(tag='div'){this.tag=tag;this.children=[];this.handlers={};this.elements={};this.hidden=false;this.disabled=false;this.open=false;this.value='';this.checked=false;this._text='';}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this._text='';this.children=[...nodes];}
  setAttribute(name,value){this[name]=value;}
  querySelector(){return this.submit??=new Node('button');}
  addEventListener(name,handler){(this.handlers[name]??=[]).push(handler);}
  showModal(){this.open=true;}
  close(){this.open=false;for(const handler of this.handlers.close||[])handler({});}
  focus(){this.focused=true;}
  reset(){for(const input of Object.values(this.elements))input.value='';}
}
async function fixture({self=false,requestReset}={}){
  const nodes=new Map(),node=selector=>{if(!nodes.has(selector))nodes.set(selector,new Node());return nodes.get(selector);};
  for(const selector of ['#company-editor','#user-editor'])node(selector).elements.active=new Node('input');
  node('#admin-filter').value='all';
  const form=node('#password-reset-form');form.elements={password:new Node('input'),confirmation:new Node('input')};
  const user={id:self?'admin':'member',name:'Test user',email:'test-user@example.test',active:true,isPlatformAdmin:self,memberships:[]},requests=[];let signedOut=0;
  const tenant={context:{user:{id:'admin',isPlatformAdmin:true},company:{id:'company',active:true}},request:async(url,body,method)=>{
    if(body===undefined)return {companies:[],users:[user]};requests.push({url,body,method});if(requestReset)await requestReset();return {ok:true};
  },signInAgain:()=>{signedOut++;}};
  const context=vm.createContext({window:{BusinessTenant:tenant},document:{querySelector:node,createElement:tag=>new Node(tag)},location:{replace(){throw new Error('Unexpected navigation');}}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../admin.js'),'utf8'),context);await new Promise(resolve=>setImmediate(resolve));
  const all=root=>[root,...root.children.flatMap(all)];
  const resetButton=all(node('#admin-users')).find(item=>item.tag==='button'&&item.textContent==='Reset password');assert.ok(resetButton);resetButton.onclick();
  return {node,form,requests,get signedOut(){return signedOut;},submit:()=>form.onsubmit({preventDefault(){}})};
}

test('Reset password is visible per user and a mismatched confirmation never sends an account mutation',async()=>{
  const f=await fixture();assert.equal(f.node('#admin-password-reset').open,true);assert.match(f.node('#password-reset-user').textContent,/test-user@example.test/);
  f.form.elements.password.value='synthetic-new-password';f.form.elements.confirmation.value='different-password';await f.submit();
  assert.equal(f.requests.length,0);assert.equal(f.node('#password-reset-error').hidden,false);assert.match(f.node('#password-reset-error').textContent,/do not match/);
});

test('a confirmed reset sends only the password, preserves profile fields and clears both inputs on success',async()=>{
  const f=await fixture();f.form.elements.password.value=f.form.elements.confirmation.value='synthetic-new-password';await f.submit();
  assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,'/api/admin/users/member');assert.equal(f.requests[0].method,'PUT');assert.deepEqual(Object.keys(f.requests[0].body),['password']);assert.equal(f.requests[0].body.password,'synthetic-new-password');
  assert.equal(f.form.elements.password.value,'');assert.equal(f.form.elements.confirmation.value,'');assert.equal(f.node('#admin-password-reset').open,false);assert.match(f.node('#admin-status').textContent,/Existing sessions have been signed out/);assert.equal(f.signedOut,0);
});

test('resetting your own password returns you to sign-in and closing an unfinished reset discards its secrets',async()=>{
  const self=await fixture({self:true});assert.match(self.node('#password-reset-note').textContent,/your own password/);self.form.elements.password.value=self.form.elements.confirmation.value='synthetic-own-password';await self.submit();assert.equal(self.signedOut,1);assert.equal(self.form.elements.password.value,'');
  const cancelled=await fixture();cancelled.form.elements.password.value=cancelled.form.elements.confirmation.value='synthetic-discarded-password';cancelled.node('#password-reset-close').onclick();assert.equal(cancelled.requests.length,0);assert.equal(cancelled.form.elements.password.value,'');assert.equal(cancelled.form.elements.confirmation.value,'');
});

test('pending resets cannot be sent twice or dismissed, while a rejected reset stays editable with its error',async()=>{
  let resolve;const pending=new Promise(done=>{resolve=done;}),f=await fixture({requestReset:()=>pending});f.form.elements.password.value=f.form.elements.confirmation.value='synthetic-pending-password';const first=f.submit();await f.submit();f.node('#password-reset-close').onclick();assert.equal(f.requests.length,1);assert.equal(f.node('#admin-password-reset').open,true);resolve();await first;
  const rejected=await fixture({requestReset:async()=>{throw new Error('Platform administrator access is required.');}});rejected.form.elements.password.value=rejected.form.elements.confirmation.value='synthetic-rejected-password';await rejected.submit();assert.equal(rejected.node('#admin-password-reset').open,true);assert.equal(rejected.node('#password-reset-error').hidden,false);assert.match(rejected.node('#password-reset-error').textContent,/administrator/);assert.equal(rejected.form.querySelector().disabled,false);
});
