(function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const outcome=v=>v===true?'Met':v===false?'Not met':'Not assessed';
 function render(data,rows,{rebase=false}={}){
  const draft=data.draft;
  return '<section class="pilot-assessment"><div class="eyebrow">'+(data.canSave?'PILOT ASSESSMENT / WORK IN PROGRESS':'PILOT ASSESSMENT / READ ONLY')+'</div><h2>'+esc(data.pilot.buyerCompany)+'</h2><p>'+esc(data.notice)+'</p><p>Ledger revision '+data.revision+' · '+esc(data.pilot.status.replaceAll('_',' '))+'</p>'+
   (draft?'<p>Saved draft v'+draft.version+' · '+esc(new Date(draft.savedAt).toISOString())+' · '+esc(draft.actorId)+'. This is not a final assessment.</p>':'<p>No saved assessment draft.</p>')+
   (!data.canSave?'<p class="forge-warning">Read only. This pilot or archived project does not accept assessment changes.</p>':!data.canFinalize?'<p class="forge-warning">You can save preparation now. Final assessment is unavailable until delivery ends: '+esc(data.pilot.endsOn||'delivery end not recorded')+'. Server date: '+esc(data.today)+' · Europe/Belgrade.</p>':'<p>Delivery has ended. Review every criterion and evidence before finalizing.</p>')+
   (data.claim?'<aside class="forge-warning"><strong>Open guarantee claim</strong><p>'+esc(data.claim.notes)+'</p><p>Reference: '+esc(data.claim.reference)+'. A claim alone is not proof of failure.</p></aside>':'')+
   (data.draftContextChanged?'<p class="forge-warning">The claim or assessment context changed after this draft was saved. Recheck the draft against the current claim.</p>':'')+
   (rebase?'<p class="forge-warning">Your entries were kept while the server context refreshed. Compare them with the latest saved draft before saving or finalizing.</p>':'')+
   (draft?'<details><summary>Latest saved server draft</summary><ol>'+draft.results.map((r,i)=>'<li><strong>'+esc(data.pilot.criteria[i]?.metric)+' · '+outcome(r.met)+'</strong><p>'+esc(r.evidence||'No evidence entered.')+'</p></li>').join('')+'</ol></details>':'')+
   (data.previousAssessment?'<details><summary>Previous completed assessment (separate from this draft)</summary><ol>'+data.previousAssessment.results.map(r=>'<li>'+esc(r.criterion.metric)+' · '+outcome(r.met)+'<p>'+esc(r.evidence)+'</p></li>').join('')+'</ol></details>':'')+
   '<form data-assessment-form><fieldset '+(!data.canSave?'disabled':'')+'>'+data.pilot.criteria.map((c,i)=>'<fieldset class="forge-criterion"><legend>Criterion '+(i+1)+' · '+esc(c.metric)+'</legend><p><strong>Baseline:</strong> '+esc(c.baseline)+'<br><strong>Agreed target:</strong> '+esc(c.target)+'<br><strong>Measurement:</strong> '+esc(c.measurement)+'</p><label>Observed outcome<select name="met-'+i+'" data-assessment-entry><option value="" '+(rows[i].met===null?'selected':'')+'>Not assessed yet</option><option value="yes" '+(rows[i].met===true?'selected':'')+'>Met</option><option value="no" '+(rows[i].met===false?'selected':'')+'>Not met</option></select></label><label>Measurement and evidence<textarea rows="4" name="evidence-'+i+'" maxlength="1500" data-assessment-entry>'+esc(rows[i].evidence)+'</textarea></label></fieldset>').join('')+
   (rebase?'<label class="forge-check"><input name="rebaseReviewed" type="checkbox" data-assessment-review> I compared my kept entries with the latest saved server draft and want to use this version.</label>':'')+
   (data.draftContextChanged?'<label class="forge-check"><input name="contextReviewed" type="checkbox" data-assessment-review> I reviewed the changed claim/context against these entries.</label>':'')+
   '<label class="forge-check"><input name="reviewed" type="checkbox" data-assessment-review> I reviewed every agreed criterion and its measurement evidence. Finalize this assessment; unmet criteria create a full-refund obligation.</label><p data-assessment-summary></p><div class="forge-actions"><button type="submit" class="button secondary" data-assessment-save>Save draft</button><button type="button" class="button primary" data-assessment-finalize>Finalize assessment</button></div>'+
   (draft?'<details><summary>Discard the current draft</summary><p>Discarding removes the active draft, including entries in this editor. Earlier saved versions remain in the internal pilot history.</p><label class="forge-check"><input name="discardConfirmed" type="checkbox"> Discard this draft; retain its saved history.</label><button type="button" class="button secondary" data-assessment-discard>Discard draft</button></details>':'')+
   '</fieldset></form><p role="status" data-assessment-status></p><button type="button" class="button secondary" data-assessment-refresh>Refresh context, keep my entries</button><p>Unsaved edits are kept in this open editor only. Use Save draft before leaving to continue on another device. Refresh never finalizes an assessment.</p></section>';
 }
 function create({root,server,businessId,pilotId,current,onSaved=()=>{}}){
  let closed=false,epoch=0,data=null,rows=[],busy=false,dirty=false,rebase=false,lastRequest=null;
  const active=()=>!closed&&root.isConnected!==false&&current(),path='pilots/'+encodeURIComponent(pilotId);
  const values=()=>data.pilot.criteria.map((_,i)=>{const e=root.querySelector('[data-assessment-form]').elements;return {met:e['met-'+i].value==='yes'?true:e['met-'+i].value==='no'?false:null,evidence:e['evidence-'+i].value};});
  const stored=next=>(next.draft?.results||(!next.canSave?next.previousAssessment?.results:null)||next.pilot.criteria.map(()=>({met:null,evidence:''}))).map(r=>({met:r.met,evidence:r.evidence}));
  function status(message){if(active())root.querySelector('[data-assessment-status]').textContent=message;}
  function paint(message=''){if(!active())return;root.innerHTML=render(data,rows,{rebase});bind();status(message);}
  async function load(keep=false){if(!active()||busy)return;const n=++epoch,local=keep&&data?values():null,previousRevision=data?.revision;
   if(!data)root.innerHTML='<p role="status">Reading saved assessment…</p>';else status('Refreshing server context; your entries stay in this editor…');
   try{const next=await server.forge(businessId,path+'/assessment');if(!active()||n!==epoch)return;data=next;rows=local||stored(next);rebase=!!local&&previousRevision!==next.revision;dirty=!!local;lastRequest=null;paint(local?'Context refreshed. Review your kept entries and the saved server version.':'Saved assessment loaded.');}
   catch(e){if(!active()||n!==epoch)return;if(data)status(e.message+' Your entries are still in this editor.');else{root.innerHTML='<p role="alert">'+esc(e.message)+'</p><button type="button" data-assessment-refresh>Retry</button>';root.querySelector('[data-assessment-refresh]').onclick=()=>load();}}
  }
  function update(){if(!active()||!data)return;const form=root.querySelector('[data-assessment-form]'),entry=values(),complete=entry.filter(r=>r.met!==null&&r.evidence.trim().length>=10).length,ack=!rebase||form.elements.rebaseReviewed.checked,context=!data.draftContextChanged||form.elements.contextReviewed.checked;
   root.querySelector('[data-assessment-save]').disabled=busy||!data.canSave||!ack;
   root.querySelector('[data-assessment-finalize]').disabled=busy||!data.canFinalize||complete!==entry.length||!form.elements.reviewed.checked||!ack||!context;
   root.querySelector('[data-assessment-refresh]').disabled=busy;const discard=root.querySelector('[data-assessment-discard]');if(discard)discard.disabled=busy||!data.canSave;
   root.querySelector('[data-assessment-summary]').textContent=complete+' / '+entry.length+' criteria have an outcome and at least 10 characters of evidence. '+(dirty?'Unsaved edits.':'');
  }
  async function mutate(kind){if(!active()||busy||!data.canSave)return;const form=root.querySelector('[data-assessment-form]');if(rebase&&!form.elements.rebaseReviewed.checked){status('Compare the latest saved draft before continuing.');return;}
   rows=values();let body={};
   if(kind==='assessment-draft')body={results:rows,contextReviewed:form.elements.contextReviewed?.checked===true};
   else if(kind==='assessment-draft-discard'){if(!form.elements.discardConfirmed?.checked){status('Confirm discarding this draft first.');return;}}
   else{if(!data.canFinalize||rows.some(r=>r.met===null||r.evidence.trim().length<10)||!form.elements.reviewed.checked||data.draftContextChanged&&!form.elements.contextReviewed.checked){status('Review every criterion, evidence and changed context after delivery ends.');return;}body={results:rows,draftVersion:data.draft?.version||0,reviewed:true,contextReviewed:form.elements.contextReviewed?.checked===true};}
   const payload={...body,expectedRevision:data.revision},key=JSON.stringify({kind,payload});if(lastRequest?.key!==key)lastRequest={key,requestId:crypto.randomUUID()};const n=epoch;
   busy=true;update();status(kind==='assess'?'Saving final assessment…':'Saving draft change…');
   let committed=false;
   try{await server.forge(businessId,path+'/'+kind,{...payload,requestId:lastRequest.requestId});committed=true;if(!active()||n!==epoch)return;onSaved();dirty=false;const next=await server.forge(businessId,path+'/assessment');if(!active()||n!==epoch)return;data=next;rows=stored(next);rebase=false;lastRequest=null;paint(kind==='assess'?'Final assessment saved. The pilot outcome was updated.':kind==='assessment-draft'?'Draft saved on the server. Pilot outcome is unchanged.':'Draft discarded. Earlier saves remain in history.');}
   catch(e){if(active()&&n===epoch)status(committed?'Your change was saved, but the refreshed context is unavailable. Keep this editor open and refresh context before continuing.':e.message+' Your entries are preserved. Retry the same save, or refresh context to compare server changes.');}
   finally{busy=false;if(active()&&n===epoch)update();}
  }
  function bind(){const form=root.querySelector('[data-assessment-form]');form.onsubmit=e=>{e.preventDefault();return mutate('assessment-draft');};root.querySelector('[data-assessment-finalize]').onclick=()=>mutate('assess');root.querySelector('[data-assessment-discard]')?.addEventListener('click',()=>mutate('assessment-draft-discard'));root.querySelector('[data-assessment-refresh]').onclick=()=>load(true);
   root.querySelectorAll('[data-assessment-entry]').forEach(input=>input.oninput=()=>{dirty=true;form.elements.reviewed.checked=false;update();status('Unsaved edits. Save draft to continue later.');});root.querySelectorAll('[data-assessment-review]').forEach(input=>input.onchange=update);update();
  }
  return {open:()=>load(),close(){closed=true;epoch++;}};
 }
 window.ForgePilotAssessment={create,render};
})();
