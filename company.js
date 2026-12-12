(async function(){
  'use strict';
  const tenant=window.BusinessTenant;if(!tenant){location.replace('/login');return;}
  const {context,request}=tenant,$=selector=>document.querySelector(selector),status=$('#company-status');
  $('#company-name').textContent=context.company.name;$('#account-label').textContent=context.user.name+' · '+context.user.email+' · '+context.company.role;
  const select=$('#company-select');for(const company of context.companies){const option=document.createElement('option');option.value=company.id;option.textContent=company.name;option.selected=company.id===context.company.id;select.append(option);}
  select.onchange=()=>tenant.switchCompany(select.value).catch(error=>{select.value=context.company.id;status.textContent=error.message;});
  $('#sign-out').onclick=()=>tenant.logout().catch(error=>{status.textContent=error.message;});
  async function loadMembers(){const data=await request('/api/company/users'),body=$('#team-list');body.replaceChildren();for(const user of data.users){const row=document.createElement('tr');for(const value of [user.name,user.email,user.role]){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}body.append(row);}}
  function bind(selector,action){$(selector).onsubmit=async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');button.disabled=true;status.textContent='Saving…';try{await action(Object.fromEntries(new FormData(form)));form.reset();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};}
  if(['owner','admin'].includes(context.company.role)){$('#team-panel').hidden=false;try{await loadMembers();}catch(error){status.textContent=error.message;}}
  $('#create-company-panel').hidden=!context.user.isPlatformAdmin;
  bind('#member-form',async data=>{await request('/api/company/users',data);await loadMembers();status.textContent='Team member added.';});
  bind('#company-form',async data=>{const result=await request('/api/companies',data);await tenant.switchCompany(result.company.id);});
  bind('#password-form',async data=>{await request('/api/auth/password',data);status.textContent='Password updated. Other sessions have been signed out.';});
})();
