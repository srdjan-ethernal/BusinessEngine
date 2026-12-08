const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function fixture(){
  const deleteButtons=[],singleNodes=new Map();
  const root={
    querySelector:selector=>{if(!singleNodes.has(selector))singleNodes.set(selector,{value:'',hidden:false});return singleNodes.get(selector);},
    querySelectorAll:selector=>selector==='[data-delete-business]'?deleteButtons:[]
  };
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const context=vm.createContext({window:{},document:{querySelector:()=>root},esc,Date,Intl,
    money:value=>'€'+value,number:value=>String(value),ico:()=>'<svg aria-hidden="true"></svg>',
    PHASES:Array.from({length:4},()=>({duration:'1 day'})),
    heading:(_eyebrow,title,description,actions)=>`<header class="page-heading"><h1>${title}</h1><p>${description}</p>${actions}</header>`,
    statusPill:label=>`<span class="status-pill">${label}</span>`
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','business.js'),'utf8'),context);
  return {views:context.window.BusinessViews,deleteButtons};
}

function record(id,name){return {id,created:false,params:{name,industry:'Robotics',region:'Europe',capital:1000,roi:12,advantages:'Founder',notes:'',website:'',linkedin:''},meta:{},phases:Array.from({length:4},()=>({status:'idle'}))};}

test('each business card and details header offer safely named Delete project actions',()=>{
  const {views}=fixture();
  const projects=[record('robot','Robot factory'),record('dropshipping','Drop shipping'),record('referrals','Amazon "referrals" <script>')];
  const html=views.home({businesses:projects});
  assert.equal((html.match(/data-delete-business=/g)||[]).length,3);
  assert.equal((html.match(/>Delete project<\/button>/g)||[]).length,3);
  assert.match(html,/aria-label="Delete project Amazon &quot;referrals&quot; &lt;script&gt;"/);
  assert.doesNotMatch(html,/<script>/);
  assert.match(html,/business-card-actions/);
  const detail=views.detail(projects[2]);
  assert.equal((detail.match(/data-delete-business=/g)||[]).length,1);
  assert.match(detail,/business-title-actions[\s\S]*data-delete-business="referrals"/);
  assert.match(detail,/aria-label="Delete project Amazon &quot;referrals&quot; &lt;script&gt;"/);
  assert.doesNotMatch(detail,/<script>/);
});

test('card deletion delegates to its project callback only after a click',()=>{
  const {views,deleteButtons}=fixture(),calls=[];
  const portfolio={businesses:[record('first','First'),record('second','Second')]};
  deleteButtons.push({dataset:{deleteBusiness:'first'}},{dataset:{deleteBusiness:'second'}});
  views.bindHome(portfolio,{newBusiness(){},openBusiness(){},deleteBusiness:id=>calls.push(id)});
  assert.deepEqual(calls,[]);
  deleteButtons[1].onclick();
  assert.deepEqual(calls,['second']);
  assert.equal(portfolio.businesses.length,2,'render bindings must leave deletion to the confirmation flow');
});

test('details deletion delegates the correct project without mutating the record',()=>{
  const {views,deleteButtons}=fixture(),calls=[],project=record('detail-id','Project');
  const original=JSON.stringify(project);
  deleteButtons.push({dataset:{deleteBusiness:project.id}});
  views.bindDetail(project,{back(){},openStep(){},results(){},launch(){},deleteBusiness:id=>calls.push(id)});
  assert.deepEqual(calls,[]);
  deleteButtons[0].onclick();
  assert.deepEqual(calls,['detail-id']);
  assert.equal(JSON.stringify(project),original);
});
