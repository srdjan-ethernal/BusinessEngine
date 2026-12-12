(function () {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const events={request_started:'Request started',response_received:'Response received',usage_recorded:'Usage recorded',response_validated:'Response validated',request_failed:'Request failed',search_checkpoint_reused:'Saved search reused',search_checkpoint_saved:'Search saved',task_started:'Task started',task_completed:'Task completed',task_failed:'Task failed',checkpoint_reused:'Saved task reused',checkpoint_saved:'Task saved',artifact_render_started:'PDF rendering started',artifact_saved:'PDF saved',artifact_failed:'PDF rendering or storage failed'};
  const providers={openai:'OpenAI',gemini:'Gemini',munito:'Munito (EU)',tavily:'Tavily'};
  const blankFilters=()=>({businessId:'',provider:'',event:'',runId:'',callId:'',taskKey:''});
  const count=value=>Number.isFinite(value)&&value>=0?new Intl.NumberFormat('en-GB').format(value):'—';
  const json=value=>{try{return JSON.stringify(value??null,null,2);}catch(_){return 'This payload could not be displayed.';}};
  function timestamp(value){
    if(typeof value!=='number'||!Number.isFinite(value)||!Number.isFinite(new Date(value).getTime()))return '—';
    return '<time datetime="'+esc(new Date(value).toISOString())+'">'+esc(new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'}).format(new Date(value)))+'</time>';
  }
  const eventName=value=>events[value]||String(value||'Recorded event').replaceAll('_',' ');
  const failure=log=>/failed$/.test(log.event||'')||Number(log.httpStatus)>=400;
  const duration=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?(value<1000?Math.round(value)+' ms':(value/1000).toFixed(1)+' s'):'—';
  const truncated=log=>log.payloadTruncated===true||log.details?.truncated===true;
  const badge=log=>'<span class="ai-log-badge '+(failure(log)?'is-error':log.event==='response_validated'||log.event==='task_completed'?'is-success':'')+'">'+esc(eventName(log.event))+'</span>';
  function detail(log){
    const values=[['Project',log.businessName||log.businessId],['Task',log.taskKey],['Provider',providers[log.provider]||log.provider],['Model',log.model],['Run ID',log.runId],['Call ID',log.callId],['Reservation ID',log.reservationId],['Endpoint',log.endpoint]];
    const payloadTitle=log.event==='request_started'?'Request payload':log.event==='response_received'?'Response payload':'Recorded payload';
    return '<div class="ai-log-detail"><div class="dialog-kicker">AI COMMUNICATION / EVENT '+esc(log.sequence??'')+'</div><h2>'+esc(eventName(log.event))+'</h2><div class="ai-log-detail-status">'+badge(log)+'<span>'+timestamp(log.createdAt)+'</span><span>HTTP '+esc(log.httpStatus??'—')+' · '+duration(log.durationMs)+'</span></div><dl class="ai-log-detail-meta">'+values.filter(([,value])=>value!==null&&value!==undefined&&value!=='').map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl><div class="ai-log-token-strip"><span>Input <strong>'+count(log.inputTokens)+'</strong></span><span>Output <strong>'+count(log.outputTokens)+'</strong></span><span>Total <strong>'+count(log.totalTokens)+'</strong></span></div>'+(truncated(log)?'<p class="ai-log-truncated">This payload exceeded the stored size limit. The saved preview is truncated.</p>':'')+'<section class="ai-log-json"><h3>'+payloadTitle+'</h3><pre tabindex="0">'+esc(json(log.payload))+'</pre></section><details class="ai-log-json"><summary>Event metadata</summary><pre tabindex="0">'+esc(json(log.details||{}))+'</pre></details><p class="small-note">This reads a saved event. Viewing logs never sends a new AI request. Credentials are redacted before storage.</p>'+(log.callId?'<div class="dialog-actions"><button class="button primary" id="ai-log-call-timeline">View all events for this call</button></div>':'')+'</div>';
  }

  function saveExport({blob,filename}){
    const url=URL.createObjectURL(blob);let anchor;
    try{anchor=document.createElement('a');anchor.href=url;anchor.download=filename;document.body.append(anchor);anchor.click();}
    finally{anchor?.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  }

  function create({configured,requestList,requestDetail,requestExport,downloadExport=saveExport,getBusinesses,isCurrent,showDialog,closeDialog,dialogIsOpen=()=>true,getDialogVersion=()=>0,getEpoch=()=>0}={}){
    let root=null,scope=null,filters=blankFilters(),logs=[],nextCursor=null,loading=false,error='',loaded=false,generation=0,detailGeneration=0,context='',mountedEpoch=0,exporting=false,exportError='',exportGeneration=0,exportController=null;
    const businesses=()=>Array.isArray(getBusinesses?.())?getBusinesses():[];
    const selectedExists=()=>!filters.businessId||businesses().some(item=>item.id===filters.businessId);
    const active=()=>Boolean(root&&isCurrent?.()&&selectedExists()&&getEpoch()===mountedEpoch);
    function resetExport(){exportGeneration++;exportController?.abort();exportController=null;exporting=false;exportError='';}
    function close(){generation++;detailGeneration++;resetExport();root=null;scope=null;context='';loaded=false;logs=[];error='';loading=false;}
    function render(){
      if(!root||!isCurrent?.())return;
      const currentRoot=root;
      const opts=(items,value)=>items.map(([id,label])=>'<option value="'+esc(id)+'"'+(id===value?' selected':'')+'>'+esc(label)+'</option>').join('');
      const projects=businesses().map(item=>[item.id,item.params?.name||item.id]);
      const pageCalls=new Set(logs.map(log=>log.callId).filter(Boolean)).size;
      const tokens=logs.filter(log=>log.event==='usage_recorded').reduce((total,log)=>total+(Number.isFinite(log.totalTokens)?log.totalTokens:0),0);
      const subtitle='Inspect every recorded request, response and validation step across your projects.';
      const controls='<div class="ai-log-page-actions"><button class="button secondary" id="ai-logs-export"'+(exporting?' disabled':'')+'>'+(exporting?'Preparing export…':'Export logs')+'</button><button class="button primary" id="ai-logs-refresh"'+(loading?' disabled':'')+'>Refresh log</button></div>';
      const exportNotice='<p class="ai-log-export-note">Download the latest 100 calls with all stored requests, responses and steps. Applied project, provider, run, call and task filters are used; every step is included.</p>'+(exportError?'<div class="ai-log-error" role="alert"><strong>Logs could not be exported</strong><p>'+esc(exportError)+'</p><button class="button secondary" id="ai-logs-export-retry">Retry export</button></div>':'');
      currentRoot.innerHTML='<section class="ai-log-page"><div class="page-heading"><div><p class="eyebrow">WORKSPACE / OBSERVABILITY</p><h1>AI communication log</h1><p class="heading-description">'+subtitle+'</p></div>'+(configured?controls:'')+'</div>'+(configured?exportNotice+'<div class="ai-log-scope"><span class="ai-log-live-dot"></span><div><strong>Saved on your server</strong><p>Includes AI model calls, web search, token usage and failures. Logs begin after this feature is installed; earlier exchanges cannot be reconstructed.</p></div><span class="ai-log-readonly">Read only</span></div><section class="panel ai-log-controls"><form id="ai-log-filters"><div class="ai-log-filter-grid"><label>Project<select name="businessId" id="ai-log-project">'+opts([['','All projects'],...projects],filters.businessId)+'</select></label><label>Provider<select name="provider" id="ai-log-provider">'+opts([['','All providers'],...Object.entries(providers)],filters.provider)+'</select></label><label>Step<select name="event" id="ai-log-event">'+opts([['','All steps'],...Object.entries(events)],filters.event)+'</select></label><label>Run ID<input name="runId" id="ai-log-run" value="'+esc(filters.runId)+'" autocomplete="off" placeholder="Any research run"></label><label>Call ID<input name="callId" id="ai-log-call" value="'+esc(filters.callId)+'" autocomplete="off" placeholder="Any request"></label><label>Task ID<input name="taskKey" id="ai-log-task" value="'+esc(filters.taskKey)+'" autocomplete="off" placeholder="For example, research:3"></label></div><div class="ai-log-filter-actions"><p>Prompts, returned content and errors are available in event details. API keys are excluded.</p><button class="button secondary" type="button" id="ai-log-clear">Clear filters</button><button class="button primary" type="submit">Apply filters</button></div></form></section><div id="ai-log-results" aria-busy="'+loading+'">'+(error?'<div class="ai-log-error" role="alert"><strong>Logs could not be loaded</strong><p>'+esc(error)+'</p><button class="button secondary" id="ai-log-retry">Try again</button></div>':'')+(loading&&!logs.length?'<div class="ai-log-empty" role="status"><span class="ai-log-loading"></span><h2>Reading saved communication</h2><p>No AI calls are started by this page.</p></div>':logs.length?'<section class="panel ai-log-records"><div class="ai-log-results-heading"><div><h2>'+count(logs.length)+' recorded events</h2><p>Newest first · '+count(pageCalls)+' calls on this page · '+count(tokens)+' known usage tokens on this page</p></div><span>'+count(logs.filter(failure).length)+' failed events</span></div><div class="table-wrap"><table class="ai-log-table"><thead><tr><th>TIME / EVENT</th><th>PROJECT / TASK</th><th>PROVIDER / MODEL</th><th>STEP</th><th>HTTP / DURATION</th><th>TOKENS IN / OUT</th><th></th></tr></thead><tbody>'+logs.map(log=>'<tr><td>'+timestamp(log.createdAt)+'<small>#'+esc(log.sequence??'')+'</small></td><td><strong>'+esc(log.businessName||log.businessId)+'</strong><small>'+esc(log.taskKey||'Research run')+'</small></td><td><strong>'+esc(providers[log.provider]||log.provider||'—')+'</strong><small>'+esc(log.model||'—')+'</small></td><td>'+badge(log)+(truncated(log)?'<small>Payload preview</small>':'')+(log.callId?'<button class="ai-log-call-link" data-log-call="'+esc(log.callId)+'">'+esc(String(log.callId).slice(0,12))+'…</button>':'')+'</td><td>'+esc(log.httpStatus??'—')+'<small>'+duration(log.durationMs)+'</small></td><td>'+count(log.inputTokens)+' / '+count(log.outputTokens)+'<small>Total '+count(log.totalTokens)+'</small></td><td><button class="table-action" data-ai-log="'+esc(log.id)+'" aria-label="View '+esc(eventName(log.event))+' details">View event ↗</button></td></tr>').join('')+'</tbody></table></div><div class="ai-log-pagination"><span>Showing up to 50 events per page. Refresh to see new activity.</span>'+(nextCursor?'<button class="button secondary" id="ai-logs-next"'+(loading?' disabled':'')+'>Older events →</button>':'')+'</div></section>':!error?'<div class="ai-log-empty"><h2>No recorded events'+(Object.values(filters).some(Boolean)?' match these filters':' yet')+'</h2><p>Events appear when real research communicates with an external service. Existing saved plans do not create historical logs.</p></div>':'')+'</div>':'<div class="ai-log-empty"><h2>AI logs are available in the server workspace</h2><p>Open the Node or Hetzner edition to review saved communication with external AI models. This static demo does not make external requests or store server logs.</p></div>')+'</section>';
      if(!configured)return;
      const find=selector=>currentRoot.querySelector(selector);
      const bind=(selector,action)=>{const node=find(selector);if(node)node.onclick=action;};
      bind('#ai-logs-refresh',()=>load());bind('#ai-log-retry',()=>load());bind('#ai-logs-next',()=>load(nextCursor));bind('#ai-logs-export',()=>exportLogs());bind('#ai-logs-export-retry',()=>exportLogs());
      bind('#ai-log-clear',()=>{filters=blankFilters();return load();});
      const form=find('#ai-log-filters');if(form)form.onsubmit=event=>{event.preventDefault();filters=Object.fromEntries(['businessId','provider','event','runId','callId','taskKey'].map((key,index)=>[key,String(find(['#ai-log-project','#ai-log-provider','#ai-log-event','#ai-log-run','#ai-log-call','#ai-log-task'][index])?.value||'').trim()]));return load();};
      currentRoot.querySelectorAll('[data-ai-log]').forEach(button=>button.onclick=()=>openDetail(button.dataset.aiLog));
      currentRoot.querySelectorAll('[data-log-call]').forEach(button=>button.onclick=()=>viewCall(button.dataset.logCall));
    }
    async function load(cursor){
      if(!configured||!active())return;
      resetExport();
      const version=++generation;detailGeneration++;loading=true;error='';if(!cursor){logs=[];nextCursor=null;}render();
      try{
        const data=await requestList({...filters,...(cursor?{cursor}:{}),limit:50});
        if(version!==generation||!active())return;
        if(!Array.isArray(data?.logs)||data.logs.some(log=>!log||typeof log.id!=='string'))throw new Error('The server returned an invalid communication log.');
        logs=data.logs;nextCursor=typeof data.nextCursor==='string'&&data.nextCursor?data.nextCursor:null;loaded=true;
      }catch(failed){if(version!==generation||!active())return;error=failed?.message||'The saved log could not be read.';}
      finally{if(version===generation&&active()){loading=false;render();}}
    }
    async function exportLogs(){
      if(!configured||!active()||exporting)return;
      const version=++exportGeneration,ownerRoot=root,ownerContext=context,selected=JSON.stringify(filters);
      const current=()=>version===exportGeneration&&root===ownerRoot&&context===ownerContext&&JSON.stringify(filters)===selected&&active();
      exportController=new AbortController();const signal=exportController.signal;
      exporting=true;exportError='';render();
      try{
        if(typeof requestExport!=='function')throw new Error('Refresh the application to load the log export feature.');
        const exportFilters=Object.fromEntries(['businessId','provider','runId','callId','taskKey'].filter(key=>filters[key]).map(key=>[key,filters[key]]));
        const file=await requestExport(exportFilters,{signal});
        if(!current())return;
        if(!file?.blob||typeof file.filename!=='string'||!/^BusinessEngine-ai-logs-[A-Za-z0-9._-]{1,100}\.json$/.test(file.filename))throw new Error('The server returned an invalid log export. Try again.');
        await downloadExport(file);
      }catch(failed){if(current())exportError=failed?.message||'The log export could not be prepared. Try again.';}
      finally{if(current()){exporting=false;exportController=null;render();}}
    }
    function viewCall(callId){filters={...filters,callId,event:'',provider:''};closeDialog?.();return load();}
    async function openDetail(id){
      if(!active())return;
      const version=++detailGeneration,listing=generation,ownerRoot=root;
      showDialog('<div class="dialog-kicker">AI COMMUNICATION / SAVED EVENT</div><h2>Loading event details</h2><p class="dialog-text">Reading the stored request or response. No AI request is started.</p>');
      const dialogVersion=getDialogVersion();
      const current=()=>version===detailGeneration&&listing===generation&&root===ownerRoot&&active()&&dialogIsOpen()&&getDialogVersion()===dialogVersion;
      try{
        const data=await requestDetail(id);if(!current())return;
        if(data?.log?.id!==id)throw new Error('The server returned a different communication event.');
        showDialog(detail(data.log));
        const button=typeof document==='object'?document.querySelector('#ai-log-call-timeline'):null;
        if(button)button.onclick=()=>viewCall(data.log.callId);
      }catch(failed){if(current())showDialog('<div class="dialog-kicker">AI COMMUNICATION / SAVED EVENT</div><h2>Event could not be loaded</h2><p class="dialog-text">'+esc(failed?.message||'Try opening this event again.')+'</p>');}
    }
    function mount(element,{businessId='',epoch=0}={}){
      const next=String(businessId),nextContext=next+'\0'+epoch+'\0'+businesses().map(item=>item.id).sort().join('\0');
      root=element;
      mountedEpoch=epoch;
      if(context!==nextContext){generation++;detailGeneration++;resetExport();scope=next;filters={...blankFilters(),businessId:next};logs=[];nextCursor=null;error='';loading=false;loaded=false;context=nextContext;}
      if(!selectedExists()){generation++;detailGeneration++;logs=[];nextCursor=null;loading=false;error='This project is no longer in your workspace.';render();return;}
      render();if(configured&&!loaded&&!loading&&!error)return load();
    }
    return {mount,close,refresh:()=>load(),openDetail,exportLogs};
  }
  window.AiLogs={create,detail,saveExport};
})();
