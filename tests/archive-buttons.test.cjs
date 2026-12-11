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

test('archived cards follow active cards and provide restore actions while remaining searchable',()=>{
 const {views}=fixture();
 const archived={...record('old','Archived <project>'),archivedAt:100};
 const html=views.home({businesses:[archived,record('active','Active project')]});
 assert.ok(html.indexOf('data-business-card="active"')<html.indexOf('data-business-card="old"'));
 assert.match(html,/Archived projects/);assert.match(html,/data-business-status="archived"/);assert.match(html,/Restore project/);
 assert.match(html,/Archived &lt;project&gt;/);assert.match(html,/data-archive-business="active"/);
 assert.match(views.detail(archived),/All saved results remain available/);
});
