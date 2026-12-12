(function(){
  'use strict';
  const context=window.BUSINESS_ENGINE_TENANT;if(!context)return;
  const scope=context.company.id+'/'+context.user.id,originalFetch=window.fetch.bind(window);
  let leaving=false;
  function leave(path='/app'){if(leaving)return;leaving=true;document.body.style.visibility='hidden';location.replace(path);}
  window.fetch=async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:String(input),location.href);
    if(url.origin!==location.origin||!url.pathname.startsWith('/api/'))return originalFetch(input,options);
    if(leaving)throw new Error('Your account changed. Reload this page.');
    const headers=new Headers(options.headers||(input instanceof Request?input.headers:undefined));headers.set('X-BusinessEngine-Scope',scope);
    const response=await originalFetch(input,{...options,headers});
    const returned=response.headers.get('X-BusinessEngine-Scope');
    if(response.status===401||returned&&returned!==scope){leave(response.status===401?'/login':'/app');throw new Error('Your account changed. Reload this page.');}
    if(response.status===409){const body=await response.clone().json().catch(()=>null);if(body?.code==='workspace_changed'){leave();throw new Error(body.error);}}
    return response;
  };
  async function request(path,body,method=body===undefined?'GET':'POST'){
    const response=await fetch(path,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'The action could not be completed.');return data;
  }
  function changed(path){try{localStorage.setItem('businessengine-account-change',Date.now()+':'+Math.random());}catch{}leave(path);}
  async function switchCompany(companyId){await request('/api/auth/company',{companyId});changed('/app');}
  async function logout(){await request('/api/auth/logout',{});changed('/login');}
  window.addEventListener('storage',event=>{if(event.key==='businessengine-account-change')leave('/app');});
  window.addEventListener('pageshow',event=>{if(event.persisted)leave('/app');});
  window.BusinessTenant={context,request,switchCompany,logout,signInAgain:()=>changed('/login')};
  const workspace=document.querySelector('.workspace-select');
  if(workspace){
    workspace.replaceChildren();const select=document.createElement('select');select.setAttribute('aria-label','Active company');
    for(const company of context.companies){const option=document.createElement('option');option.value=company.id;option.textContent=company.name;option.selected=company.id===context.company.id;select.append(option);}
    select.onchange=async()=>{select.disabled=true;try{await switchCompany(select.value);}catch(error){select.disabled=false;select.value=context.company.id;alert(error.message);}};
    const link=document.createElement('a');link.href='/company';link.textContent='Company & team';workspace.append(select,link);
    if(context.user.isPlatformAdmin){const admin=document.createElement('a');admin.href='/admin';admin.textContent='Administration';workspace.append(admin);}
  }
  document.querySelectorAll('[data-platform-admin-link]').forEach(link=>{link.hidden=!context.user.isPlatformAdmin;});
  const profile=document.querySelector('.profile');
  if(profile){profile.replaceChildren();const info=document.createElement('div');info.textContent=context.user.name;const email=document.createElement('small');email.textContent=context.user.email;info.append(email);const button=document.createElement('button');button.type='button';button.textContent='Sign out';button.onclick=()=>logout().catch(error=>alert(error.message));profile.append(info,button);}
  const avatar=document.querySelector('.top-avatar');if(avatar)avatar.textContent=context.user.name.slice(0,2).toUpperCase();
})();
