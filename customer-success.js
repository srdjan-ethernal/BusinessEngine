(function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const health={healthy:'Healthy · owner recorded',at_risk:'At risk · owner recorded',blocked:'Blocked · owner recorded'};
 const input=(name,label,value='',type='text')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" required data-success-entry></label>';
 const area=(name,label,value='')=>'<label>'+label+'<textarea name="'+name+'" rows="3" minlength="10" maxlength="1500" required data-success-entry>'+esc(value)+'</textarea></label>';
 function render(d,local,{rebase=false}={}){
  const saved=d.saved,r=saved?.lastReview;
  return '<section class="pilot-assessment customer-success"><h2>Customer success · '+esc(d.pilot.buyerCompany)+'</h2><p>'+esc(d.notice)+'</p>'+
   (!d.canEdit?'<p class="forge-warning">Read only. Record or restore customer handover and an available annual quote in an active project before changing reviews.</p>':'')+
   (d.financialNeedsReview?'<p class="forge-warning">Annual financial records need review. You can still record actual customer observations; this does not resolve the payment issue.</p>':'')+
   (saved?.paused?'<p class="forge-warning">Reviews paused · '+esc(saved.pauseReason)+'. Plan the next review or record a completed review to resume.</p>':'<p>Next review: '+esc(saved?.nextReviewOn||'Not scheduled · plan the first review')+'. This date is a customer follow-up, not a contract renewal date.</p>')+
   (r?'<section aria-label="Last recorded customer review"><h3>'+esc(health[r.health]||r.health)+' · '+esc(r.reviewedOn)+'</h3><p><strong>Observed outcome:</strong> '+esc(r.outcome)+'</p><p><strong>Evidence:</strong> '+esc(r.evidence)+'</p><p><strong>Next action:</strong> '+esc(r.nextAction)+'</p><p>Recorded by '+esc(r.actorId)+' · '+esc(new Date(r.recordedAt).toISOString())+'. '+saved.reviewCount+' review(s) recorded. Earlier versions remain in the pilot dossier history.</p></section>':'<p>No customer review has been recorded. No outcome or health status is assumed.</p>')+
   (rebase?'<aside class="forge-warning"><p>Your local entries were kept. Compare them with the latest saved review above and the current schedule before continuing.</p><label class="forge-check"><input name="compared" type="checkbox" data-success-compared> I compared my entries with the latest customer review and schedule.</label></aside>':'')+
   '<form data-success-plan><fieldset data-success-controls '+(!d.canEdit?'disabled':'')+'><legend>Plan next review</legend>'+input('planOn','Next review date',local.planOn,'date')+area('planNotes','Review agenda / reason for scheduling',local.planNotes)+'<button class="button secondary" type="submit" data-success-schedule>Save review plan</button></fieldset></form>'+
   '<form data-success-review><fieldset data-success-controls '+(!d.canEdit?'disabled':'')+'><legend>Record a completed customer review</legend>'+input('reviewedOn','Actual review date',local.reviewedOn,'date')+'<label>Customer health<select name="health" required data-success-entry><option value="">Choose an observed status</option>'+Object.entries(health).map(([id,label])=>'<option value="'+id+'" '+(local.health===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+area('outcome','Observed customer outcome',local.outcome)+area('evidence','Measurement or customer feedback evidence',local.evidence)+area('nextAction','Next action agreed / planned',local.nextAction)+input('nextReviewOn','Following review date',local.nextReviewOn,'date')+'<label class="forge-check"><input name="reviewed" type="checkbox" data-success-reviewed> I reviewed the actual observation, evidence, next action and dates. Save this as an owner-recorded customer review.</label><button class="button primary" type="submit" data-success-record>Record customer review</button></fieldset></form>'+
   '<form data-success-pause><fieldset data-success-controls '+(!d.canEdit?'disabled':'')+'><legend>Pause review reminders</legend><p>Pausing reminders does not terminate service or change the annual agreement.</p>'+area('pauseReason','Reason for pausing reviews',local.pauseReason)+'<button class="button secondary" type="submit" data-success-pause-button '+(saved?.paused?'disabled':'')+'>Pause customer reviews</button></fieldset></form><p role="status" data-success-status></p><button class="button secondary" type="button" data-success-refresh>Refresh context, keep my entries</button></section>';
 }
 const defaults=d=>({planOn:d.saved?.nextReviewOn||'',planNotes:d.saved?.notes||'',reviewedOn:'',health:'',outcome:'',evidence:'',nextAction:'',nextReviewOn:'',pauseReason:''});
 function create({root,server,businessId,pilotId,current,onSaved=()=>{}}){
  let closed=false,epoch=0,data=null,local=null,busy=false,rebase=false,lastRequest=null,needsRefresh=false;
  const path='pilots/'+encodeURIComponent(pilotId),active=()=>!closed&&root.isConnected!==false&&current();
  const get=name=>root.querySelector('[name="'+name+'"]');
  const values=()=>Object.fromEntries(Object.keys(local).map(k=>[k,get(k).value]));
  const status=s=>{if(active())root.querySelector('[data-success-status]').textContent=s;};
  function update(){if(!active()||!data)return;const compared=!rebase||get('compared').checked,locked=busy||!data.canEdit||needsRefresh;
   root.querySelectorAll('[data-success-controls]').forEach(f=>f.disabled=locked);
   root.querySelector('[data-success-schedule]').disabled=locked||!compared;
   root.querySelector('[data-success-record]').disabled=locked||!compared||!get('reviewed').checked;
   root.querySelector('[data-success-pause-button]').disabled=locked||!compared||!!data.saved?.paused;
   root.querySelector('[data-success-refresh]').disabled=busy;
  }
  function paint(message=''){root.innerHTML=render(data,local,{rebase});Object.keys(local).forEach(k=>get(k).value=local[k]);get('reviewed').checked=false;if(rebase)get('compared').checked=false;bind();update();status(message);}
  async function load(keep=false){if(busy)return;const n=++epoch,kept=keep&&local?values():null;busy=true;if(!data)root.innerHTML='<p role="status">Reading customer success…</p>';else update();
   try{const next=await server.forge(businessId,path+'/customer-success');if(!active()||n!==epoch)return;data=next;local=kept||defaults(next);rebase=!!kept;lastRequest=null;needsRefresh=false;paint();}
   catch(e){if(active()&&n===epoch){if(data)status(e.message+' Your entries are preserved.');else{root.innerHTML='<p role="alert">'+esc(e.message)+'</p><button type="button" data-success-refresh>Retry</button>';root.querySelector('[data-success-refresh]').onclick=()=>load();}}}
   finally{busy=false;if(active()&&n===epoch&&data)update();}
  }
  async function mutate(kind){if(!active()||busy||!data?.canEdit||needsRefresh||rebase&&!get('compared').checked)return;local=values();let body;
   if(kind==='success-schedule')body={nextReviewOn:local.planOn,notes:local.planNotes};
   else if(kind==='success-pause'){if(data.saved?.paused)return;body={reason:local.pauseReason};}
   else{if(!get('reviewed').checked)return;body=Object.fromEntries(['reviewedOn','health','outcome','evidence','nextAction','nextReviewOn'].map(k=>[k,local[k]]));body.reviewed=true;}
   const payload={...body,expectedRevision:data.revision,expectedSalesRevision:data.annualOffer?.workspaceRevision},key=JSON.stringify({kind,payload});if(lastRequest?.key!==key)lastRequest={key,requestId:crypto.randomUUID()};const n=epoch;busy=true;update();status('Saving customer success…');let committed=false;
   try{await server.forge(businessId,path+'/'+kind,{...payload,requestId:lastRequest.requestId});committed=true;if(!active()||n!==epoch)return;onSaved();const next=await server.forge(businessId,path+'/customer-success');if(!active()||n!==epoch)return;const kept=local;data=next;local=defaults(next);if(kind!=='success-review')for(const k of ['reviewedOn','health','outcome','evidence','nextAction','nextReviewOn'])local[k]=kept[k];if(kind==='success-pause'){local.planOn=kept.planOn;local.planNotes=kept.planNotes;}if(kind!=='success-pause')local.pauseReason=kept.pauseReason;rebase=false;lastRequest=null;paint(kind==='success-review'?'Customer review recorded. No message, renewal or payment was executed.':kind==='success-pause'?'Review reminders paused. Customer service and contract terms are unchanged.':'Next customer review planned.');}
   catch(e){if(active()&&n===epoch){needsRefresh=committed;status(committed?'Your change was saved, but the refreshed context is unavailable. Refresh before another change.':e.message+' Your entries are preserved. Retry the same save or refresh to compare changes.');}}
   finally{busy=false;if(active()&&n===epoch)update();}
  }
  function bind(){for(const [selector,kind] of [['[data-success-plan]','success-schedule'],['[data-success-review]','success-review'],['[data-success-pause]','success-pause']])root.querySelector(selector).onsubmit=e=>{e.preventDefault();return mutate(kind);};root.querySelector('[data-success-refresh]').onclick=()=>load(true);
   root.querySelectorAll('[data-success-entry]').forEach(el=>el.oninput=()=>{get('reviewed').checked=false;update();status('Unsaved entries. Review evidence and dates before recording a completed review.');});root.querySelector('[data-success-reviewed]').onchange=update;root.querySelector('[data-success-compared]')?.addEventListener('change',update);
  }
  return {open:()=>load(),close(){closed=true;epoch++;}};
 }
 window.ForgeCustomerSuccess={render,create};
})();
