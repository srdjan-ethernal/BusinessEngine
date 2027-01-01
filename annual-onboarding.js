(function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function render(d,rows,{rebase=false}={}){
  return '<section class="pilot-assessment annual-onboarding"><h2>Customer onboarding · '+esc(d.pilot.buyerCompany)+'</h2><p>'+esc(d.notice)+'</p><p>'+d.completedCount+' / 5 saved steps completed · '+d.blockedCount+' blocked.</p>'+
   (d.annualOffer?.available?'<p>Annual quote '+esc(d.annualOffer.reference)+' · '+esc(d.annualOffer.state)+'.</p>':'<p class="forge-warning">The annual quote is unavailable in this project. Changes are disabled.</p>')+
   (!d.financialReady?'<p class="forge-warning">Customer handover requires an accepted annual quote, its full recorded payment and the frozen tier price. You may prepare the checklist first.</p>':'')+
   (d.handover?'<p><strong>Customer handover recorded · '+esc(d.handover.handedOverOn)+'</strong> · '+esc(d.handover.actorId)+'. This does not activate a subscription.</p>':'')+
   (d.handoverNeedsReview?'<p class="forge-warning">Annual financial records changed after handover. Review the source records and reopen the checklist if a correction is needed. Recorded history remains intact.</p>':'')+
   (!d.canEdit&&!d.canReopen?'<p>Read only · archived project, unavailable quote or closed editing context.</p>':'')+
   (rebase?'<aside class="forge-warning"><p>Your local entries were kept. Compare them with the latest saved checklist before saving.</p><ol>'+d.items.map(r=>'<li>'+esc(r.title)+' · '+esc(r.status)+' · '+esc(r.dueOn||'No due date')+'<p>'+esc(r.evidence||'No evidence entered.')+'</p></li>').join('')+'</ol></aside>':'')+
   '<form data-onboarding-form><fieldset '+(!d.canEdit?'disabled':'')+'>'+rows.map((r,i)=>'<fieldset class="forge-criterion"><legend>'+esc(d.items[i].title)+'</legend><label>Status<select name="status-'+i+'" data-onboarding-entry>'+['todo','blocked','done'].map(v=>'<option value="'+v+'" '+(r.status===v?'selected':'')+'>'+({todo:'To do',blocked:'Blocked',done:'Done · owner recorded'}[v])+'</option>').join('')+'</select></label><label>Due date<input name="due-'+i+'" type="date" value="'+esc(r.dueOn)+'" data-onboarding-entry></label><label>Evidence or blocker details<textarea name="evidence-'+i+'" rows="3" maxlength="1500" data-onboarding-entry>'+esc(r.evidence)+'</textarea></label></fieldset>').join('')+
   (rebase?'<label class="forge-check"><input name="compared" type="checkbox" data-onboarding-review> I compared my entries with the latest saved checklist and want to use them.</label>':'')+
   '<button class="button secondary" type="submit" data-onboarding-save>Save onboarding checklist</button><p>Done or blocked steps require evidence or blocker details. Save all edits before recording handover.</p><label>Actual customer handover date<input name="handedOverOn" type="date" max="'+esc(d.today)+'" data-onboarding-review></label><label class="forge-check"><input name="reviewed" type="checkbox" data-onboarding-review> I reviewed the five saved steps, the actual customer handover and the annual Sales records. Record this internal handover review.</label><button class="button primary" type="button" data-onboarding-handover>Record customer handover</button></fieldset></form>'+
   (d.canReopen?'<label>Reason for reopening<textarea name="reopenReason" rows="3" maxlength="1500" data-onboarding-reason></textarea></label><button class="button secondary" type="button" data-onboarding-reopen>Reopen onboarding for correction</button>':'')+
   '<p role="status" data-onboarding-status></p><button class="button secondary" type="button" data-onboarding-refresh>Refresh context, keep my entries</button></section>';
 }
 function create({root,server,businessId,pilotId,current,onSaved=()=>{}}){
  let closed=false,epoch=0,data=null,rows=[],busy=false,dirty=false,rebase=false,lastRequest=null;
  const path='pilots/'+encodeURIComponent(pilotId),active=()=>!closed&&root.isConnected!==false&&current(),form=()=>root.querySelector('[data-onboarding-form]');
  const values=()=>rows.map((r,i)=>({id:r.id,status:form().elements['status-'+i].value,dueOn:form().elements['due-'+i].value,evidence:form().elements['evidence-'+i].value}));
  const status=message=>{if(active())root.querySelector('[data-onboarding-status]').textContent=message;};
  function update(){if(!active()||!data)return;const f=form(),compared=!rebase||f.elements.compared.checked;
   root.querySelector('[data-onboarding-save]').disabled=busy||!data.canEdit||!compared;
   root.querySelector('[data-onboarding-handover]').disabled=busy||dirty||rebase||!data.canHandover||!f.elements.reviewed.checked||!f.elements.handedOverOn.value;
   root.querySelector('[data-onboarding-refresh]').disabled=busy;const reopen=root.querySelector('[data-onboarding-reopen]');if(reopen)reopen.disabled=busy;
  }
  function paint(message=''){root.innerHTML=render(data,rows,{rebase});const f=form();rows.forEach((r,i)=>{f.elements['status-'+i].value=r.status;f.elements['due-'+i].value=r.dueOn;f.elements['evidence-'+i].value=r.evidence;});f.elements.reviewed.checked=false;f.elements.handedOverOn.value='';if(rebase)f.elements.compared.checked=false;bind();update();status(message);}
  async function load(keep=false){if(busy)return;const n=++epoch,local=keep&&data?values():null;if(!data)root.innerHTML='<p role="status">Reading customer onboarding…</p>';busy=true;
   try{const next=await server.forge(businessId,path+'/onboarding');if(!active()||n!==epoch)return;data=next;rows=local||next.items.map(({id,status,dueOn,evidence})=>({id,status,dueOn,evidence}));dirty=!!local;rebase=!!local;lastRequest=null;paint();}
   catch(e){if(active()&&n===epoch){if(data)status(e.message+' Your entries are preserved.');else{root.innerHTML='<p role="alert">'+esc(e.message)+'</p><button type="button" data-onboarding-refresh>Retry</button>';root.querySelector('[data-onboarding-refresh]').onclick=()=>load();}}}
   finally{busy=false;if(active()&&n===epoch&&data)update();}
  }
  async function mutate(kind){if(!active()||busy||!data)return;const f=form();if(kind==='onboarding-save'&&(!data.canEdit||rebase&&!f.elements.compared.checked))return;
   let payload={expectedRevision:data.revision,expectedSalesRevision:data.annualOffer?.workspaceRevision};
   if(kind==='onboarding-save'){rows=values();payload.items=rows;}
   else if(kind==='onboarding-handover'){if(dirty||rebase||!data.canHandover||!f.elements.reviewed.checked||!f.elements.handedOverOn.value)return;payload={...payload,reviewed:true,handedOverOn:f.elements.handedOverOn.value};}
   else{if(!data.canReopen)return;payload.reason=root.querySelector('[data-onboarding-reason]').value;}
   const key=JSON.stringify({kind,payload});if(lastRequest?.key!==key)lastRequest={key,requestId:crypto.randomUUID()};const n=epoch;busy=true;update();let saved=false;
   try{await server.forge(businessId,path+'/'+kind,{...payload,requestId:lastRequest.requestId});saved=true;if(!active()||n!==epoch)return;onSaved();const next=await server.forge(businessId,path+'/onboarding');if(!active()||n!==epoch)return;data=next;rows=next.items.map(({id,status,dueOn,evidence})=>({id,status,dueOn,evidence}));dirty=false;rebase=false;lastRequest=null;paint(kind==='onboarding-handover'?'Customer handover review recorded. No service or account was activated.':kind==='onboarding-reopen'?'Checklist reopened. Previous handover remains in pilot history.':'Onboarding checklist saved.');}
   catch(e){if(active()&&n===epoch)status(saved?'Your change was saved, but the refreshed context is unavailable. Refresh before continuing.':e.message+' Your entries are preserved. Retry the same save or refresh context to compare changes.');}
   finally{busy=false;if(active()&&n===epoch)update();}
  }
  function bind(){const f=form();f.onsubmit=e=>{e.preventDefault();return mutate('onboarding-save');};root.querySelector('[data-onboarding-handover]').onclick=()=>mutate('onboarding-handover');root.querySelector('[data-onboarding-reopen]')?.addEventListener('click',()=>mutate('onboarding-reopen'));root.querySelector('[data-onboarding-refresh]').onclick=()=>load(true);
   root.querySelectorAll('[data-onboarding-entry]').forEach(el=>el.oninput=()=>{dirty=true;f.elements.reviewed.checked=false;update();status('Unsaved edits. Save the checklist before recording handover.');});root.querySelectorAll('[data-onboarding-review]').forEach(el=>{el.onchange=update;});
  }
  return {open:()=>load(),close(){closed=true;epoch++;}};
 }
 window.ForgeAnnualOnboarding={render,create};
})();
