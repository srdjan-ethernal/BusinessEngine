(function(){
  'use strict';
  const tenant=window.BusinessTenant;if(!tenant){location.replace('/login');return;}
  const $=selector=>document.querySelector(selector),context=tenant.context;
  if(!context.user.isPlatformAdmin){document.querySelector('main').textContent='Platform administrator access is required.';return;}
  let data={companies:[],users:[]},tab='companies',editing=null,loading=false,saving=false,resetUser=null,resetSaving=false;
  const dialog=$('#admin-editor'),status=$('#admin-status');
  const resetDialog=$('#admin-password-reset'),resetForm=$('#password-reset-form'),resetError=$('#password-reset-error');
  function el(tag,text,className){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;}
  function notice(message,error=false){status.textContent=message;status.className=error?'saas-error':'';}
  function badge(active){return el('span',active?'Active':'Inactive','admin-badge '+(active?'is-active':'is-inactive'));}
  function actions(item,kind){
    const cell=el('td'),edit=el('button','Edit','secondary');edit.type='button';edit.onclick=()=>open(kind,item);cell.append(edit);
    if(kind==='user'){const reset=el('button','Reset password','secondary');reset.type='button';reset.setAttribute('aria-label','Reset password for '+item.email);reset.onclick=()=>openPasswordReset(item);cell.append(reset);}
    const toggle=el('button',item.active?'Deactivate':'Reactivate',item.active?'admin-danger':'secondary');toggle.type='button';
    toggle.disabled=kind==='user'&&item.id===context.user.id;
    toggle.onclick=()=>open(kind,{...item,active:!item.active},item);cell.append(toggle);return cell;
  }
  function render(){
    $('#admin-company-warning').hidden=data.companies.find(c=>c.id===context.company.id)?.active!==false;
    const summary=$('#admin-summary');summary.replaceChildren();
    for(const [value,label] of [[data.companies.length,'Companies'],[data.companies.filter(c=>c.active).length,'Active companies'],[data.users.length,'Users'],[data.users.filter(u=>u.active).length,'Active users']]){const card=el('div');card.append(el('strong',value),el('span',label));summary.append(card);}
    const q=$('#admin-search').value.trim().toLowerCase(),filter=$('#admin-filter').value;
    const match=item=>(filter==='all'||item.active===(filter==='active'))&&(!q||[item.name,item.email,...(item.memberships||[]).map(m=>m.companyName)].filter(Boolean).join(' ').toLowerCase().includes(q));
    const companies=data.companies.filter(match),users=data.users.filter(match),companyBody=$('#admin-companies'),userBody=$('#admin-users');companyBody.replaceChildren();userBody.replaceChildren();
    for(const company of companies){const row=el('tr');row.append(el('td',company.name));const state=el('td');state.append(badge(company.active));row.append(state,el('td',company.userCount),el('td',company.projectCount),actions(company,'company'));companyBody.append(row);}
    for(const user of users){const row=el('tr'),name=el('td');name.append(el('strong',user.name),el('small',user.email));const membership=el('td');for(const item of user.memberships)membership.append(el('div',item.companyName+' · '+item.role+(item.companyActive?'':' (inactive)')));if(!user.memberships.length)membership.textContent='No memberships';const state=el('td');state.append(badge(user.active));row.append(name,membership,el('td',user.isPlatformAdmin?'Platform administrator':'Company user'),state,actions(user,'user'));userBody.append(row);}
    $('#companies-panel').hidden=tab!=='companies';$('#users-panel').hidden=tab!=='users';$('#companies-tab').setAttribute('aria-selected',String(tab==='companies'));$('#users-tab').setAttribute('aria-selected',String(tab==='users'));$('#admin-add').textContent=tab==='companies'?'Add company':'Add user';$('#admin-empty').hidden=(tab==='companies'?companies:users).length>0;
  }
  async function load(){
    if(loading)return;loading=true;$('#admin-refresh').disabled=true;$('#admin-add').disabled=true;
    try{data=await tenant.request('/api/admin/overview');render();}catch(error){notice(error.message,true);}finally{loading=false;$('#admin-refresh').disabled=false;$('#admin-add').disabled=false;}
  }
  function companyNotes(){const form=$('#company-editor');$('#company-deactivate-note').hidden=form.elements.active.checked;$('#company-reactivate-note').hidden=!(editing?.original&&!editing.original.active&&form.elements.active.checked);}
  function open(kind,item=null,original=item){
    if(loading||saving||resetSaving)return;
    editing={kind,id:item?.id||null,original};$('#admin-editor-error').hidden=true;$('#company-editor').hidden=kind!=='company';$('#user-editor').hidden=kind!=='user';$('#admin-editor-title').textContent=(item?'Edit ':'Add ')+kind;
    const form=$(kind==='company'?'#company-editor':'#user-editor');form.reset();form.elements.name.value=item?.name||'';form.elements.active.checked=item?.active??true;
    if(kind==='company'){
      const owners=$('#company-owner');owners.replaceChildren();for(const user of data.users.filter(u=>u.active)){const option=el('option',user.name+' · '+user.email);option.value=user.id;option.selected=user.id===context.user.id;owners.append(option);}$('#company-owner-label').hidden=Boolean(item);companyNotes();
    }else{
      form.elements.email.value=item?.email||'';form.elements.password.value='';form.elements.password.required=!item;
      form.elements.isPlatformAdmin.checked=item?.isPlatformAdmin??false;form.elements.active.disabled=item?.id===context.user.id;form.elements.isPlatformAdmin.disabled=item?.id===context.user.id;
      $('#admin-password-help').textContent=item?'Leave password empty to keep the existing password.':'Use an initial password for a new account.';
      $('#admin-password-title').textContent=item?'New password (optional)':'Initial password';
      $('#user-deactivate-note').hidden=form.elements.active.checked;
      const container=$('#admin-memberships');container.replaceChildren();
      for(const company of data.companies){
        const selected=item?.memberships.find(m=>m.companyId===company.id),row=el('div',undefined,'admin-membership-row'),label=el('label',undefined,'admin-check'),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=company.id;checkbox.checked=Boolean(selected)||!item&&company.id===context.company.id;
        label.append(checkbox,el('span',company.name+(company.active?'':' (inactive)')));const role=document.createElement('select');role.setAttribute('aria-label','Role in '+company.name);
        for(const value of ['member','admin','owner']){const option=el('option',value==='admin'?'Administrator':value[0].toUpperCase()+value.slice(1));option.value=value;option.selected=value===(selected?.role||'member');role.append(option);}role.disabled=!checkbox.checked;checkbox.onchange=()=>{role.disabled=!checkbox.checked;};row.append(label,role);container.append(row);
      }
    }
    dialog.showModal();form.elements.name.focus();
  }
  async function save(event){
    event.preventDefault();if(saving)return;saving=true;const form=event.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;$('#admin-editor-error').hidden=true;
    try{
      const body={name:form.elements.name.value,active:form.elements.active.checked};
      if(editing.kind==='company'){if(!editing.id)body.ownerId=form.elements.ownerId.value;}
      else{
        body.email=form.elements.email.value;body.isPlatformAdmin=form.elements.isPlatformAdmin.checked;if(form.elements.password.value)body.password=form.elements.password.value;
        body.memberships=[...$('#admin-memberships').querySelectorAll('.admin-membership-row')].filter(row=>row.querySelector('input').checked).map(row=>({companyId:row.querySelector('input').value,role:row.querySelector('select').value}));
      }
      await tenant.request('/api/admin/'+(editing.kind==='company'?'companies':'users')+(editing.id?'/'+encodeURIComponent(editing.id):''),body,editing.id?'PUT':'POST');
      const message=(editing.kind==='company'?'Company':'User')+' saved.';form.reset();dialog.close();await load();notice(message);
    }catch(error){$('#admin-editor-error').textContent=error.message;$('#admin-editor-error').hidden=false;}
    finally{saving=false;button.disabled=false;}
  }
  function openPasswordReset(user){
    if(loading||saving||resetSaving)return;
    resetUser=user;resetForm.reset();resetError.hidden=true;resetError.textContent='';
    $('#password-reset-user').textContent=user.name+' · '+user.email;
    $('#password-reset-note').textContent=user.id===context.user.id?'This resets your own password and signs you out of every session. Sign in again with the new password.':('All existing sessions will be signed out. Give the new password to the user privately; no email is sent.'+(user.active?'':' This account will remain inactive.'));
    resetDialog.showModal();resetForm.elements.password.focus();
  }
  resetForm.onsubmit=async event=>{
    event.preventDefault();if(resetSaving||!resetUser)return;
    resetError.hidden=true;
    if(resetForm.elements.password.value!==resetForm.elements.confirmation.value){resetError.textContent='The passwords do not match.';resetError.hidden=false;resetForm.elements.confirmation.focus();return;}
    const user=resetUser,button=resetForm.querySelector('button[type="submit"]');resetSaving=true;button.disabled=true;
    try{
      await tenant.request('/api/admin/users/'+encodeURIComponent(user.id),{password:resetForm.elements.password.value},'PUT');
      resetForm.reset();resetDialog.close();
      if(user.id===context.user.id){tenant.signInAgain();return;}
      notice('Password reset for '+user.email+'. Existing sessions have been signed out.');
    }catch(error){resetError.textContent=error.message;resetError.hidden=false;}
    finally{resetSaving=false;button.disabled=false;}
  };
  $('#password-reset-close').onclick=()=>{if(!resetSaving)resetDialog.close();};
  resetDialog.addEventListener('cancel',event=>{if(resetSaving)event.preventDefault();});
  resetDialog.addEventListener('close',()=>{resetForm.reset();resetUser=null;resetError.textContent='';resetError.hidden=true;});
  $('#company-editor').onsubmit=save;$('#user-editor').onsubmit=save;$('#admin-close').onclick=()=>{if(!saving)dialog.close();};dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
  $('#company-editor').elements.active.onchange=companyNotes;$('#user-editor').elements.active.onchange=()=>{$('#user-deactivate-note').hidden=$('#user-editor').elements.active.checked;};
  $('#companies-tab').onclick=()=>{tab='companies';render();};$('#users-tab').onclick=()=>{tab='users';render();};$('#admin-search').oninput=render;$('#admin-filter').onchange=render;$('#admin-add').onclick=()=>open(tab==='companies'?'company':'user');$('#admin-refresh').onclick=()=>load();$('#admin-sign-out').onclick=()=>tenant.logout().catch(error=>notice(error.message,true));
  $('#admin-company-warning').hidden=context.company.active!==false;load();
})();
