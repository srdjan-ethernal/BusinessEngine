(function () {
  'use strict';

  const configured = typeof window.BUSINESS_ENGINE_API === 'string' && window.BUSINESS_ENGINE_API.length > 0;
  const base = configured ? window.BUSINESS_ENGINE_API.replace(/\/$/, '') : '';
  const evaluations = new Map();
  const pendingEvaluations = new Map();
  const evaluationVersions = new Map();

  async function request(path, options = {}) {
    if (!configured) throw new Error('The server workspace is not configured.');
    if (!base.startsWith('/') || base.startsWith('//')) throw new Error('The API must use this website’s own origin.');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(base + path, {
        method: options.method || 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: options.raw?{Accept:'application/json','Content-Type':'application/octet-stream'}:options.body === undefined ? {Accept: 'application/json'} : {Accept: 'application/json', 'Content-Type': 'application/json'},
        body: options.raw|| (options.body === undefined ? undefined : JSON.stringify(options.body)),
        signal: controller.signal
      });
      let data;
      if(options.binary&&response.ok)return {bytes:await response.arrayBuffer(),contentType:response.headers.get('Content-Type')||'application/octet-stream'};
      try { data = await response.json(); } catch (_) { throw new Error('The server returned an unexpected response. Your local copy is preserved.'); }
      if (!response.ok) {
        const description = typeof data.error === 'string' ? data.error : data.error?.message || data.message;
        const error = new Error(description || (response.status === 401 ? 'Sign in to open this server workspace.' : 'The server could not complete that action.'));
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('The server took too long to respond. Your local copy is preserved; try again.');
      if (error instanceof TypeError) throw new Error('The server is unreachable. Your local copy is preserved; check the connection and try again.');
      throw error;
    } finally { clearTimeout(timeout); }
  }

  async function workspace() {
    const result = await request('/workspace');
    if (!Array.isArray(result.businesses)) throw new Error('The saved workspace could not be read. No local data was replaced.');
    return result;
  }

  async function bootstrap(businesses) {
    const config = await request('/config');
    if (config.mode !== 'server') throw new Error('The server workspace is not available.');
    let result = await workspace();
    if (!result.businesses.length && businesses.length) {
      try { await request('/import', {method: 'POST', body: {businesses}}); }
      catch (error) { if (error.status !== 409) throw error; }
      result = await workspace();
    }
    return {...result, config};
  }

  function evaluationKey(business, stage, ideaId) { return `${business.id}:${business.revision}:${stage}:${ideaId}`; }
  function savedEvaluation(business, stage, ideaId) { return evaluations.get(evaluationKey(business, stage, ideaId)); }
  async function loadEvaluation(business, stage, ideaId) {
    const key = evaluationKey(business, stage, ideaId);
    if (evaluations.has(key)) return evaluations.get(key);
    if (pendingEvaluations.has(key)) return pendingEvaluations.get(key);
    const version = evaluationVersions.get(business.id) || 0;
    const promise = request(`/businesses/${encodeURIComponent(business.id)}/evaluations/${stage}/${ideaId}`).then(result => {
      if (!Array.isArray(result.ratings) || !result.ratings.length) throw new Error('No saved agent evaluations are available for this idea.');
      const agentDefinitions = new Map((window.AGENTS || []).map(agent => [agent.id, agent]));
      result.ratings = result.ratings.map(rating => ({...agentDefinitions.get(rating.id || rating.agentId), ...rating, id: rating.id || rating.agentId}));
      if ((evaluationVersions.get(business.id) || 0) === version) evaluations.set(key, result);
      return result;
    }).finally(() => {if (pendingEvaluations.get(key) === promise) pendingEvaluations.delete(key);});
    pendingEvaluations.set(key, promise);
    return promise;
  }

  function reportUrl(id, ideaId, format = 'report') {
    if (!configured || !base.startsWith('/') || base.startsWith('//')) throw new Error('The API must use this website’s own origin.');
    if (typeof id !== 'string' || !id || !Number.isInteger(ideaId) || ideaId < 1 || ideaId > 100 || !['report','pdf'].includes(format)) throw new Error('Choose a saved business plan.');
    return base + `/businesses/${encodeURIComponent(id)}/plans/${ideaId}/${format}`;
  }

  async function loadReport(business, ideaId) {
    const path = reportUrl(business.id, ideaId).slice(base.length);
    const result = await request(path);
    if (!result?.report || result.report.ideaId !== ideaId || !Array.isArray(result.report.sections) || !result.report.sections.length) throw new Error('The saved detailed analysis could not be read.');
    return result;
  }

  async function aiLogs(filters={}) {
    const allowed=['businessId','runId','provider','event','callId','taskKey','cursor','limit'];
    const query=allowed.filter(key=>filters[key]!==undefined&&filters[key]!==null&&filters[key]!=='').map(key=>encodeURIComponent(key)+'='+encodeURIComponent(String(filters[key]))).join('&');
    const result=await request('/ai-logs'+(query?'?'+query:''));
    if(!Array.isArray(result?.logs))throw new Error('The saved communication log could not be read.');
    return result;
  }
  async function aiLog(id) {
    if(typeof id!=='string'||!id)throw new Error('Choose a saved communication event.');
    const result=await request('/ai-logs/'+encodeURIComponent(id));
    if(result?.log?.id!==id)throw new Error('The saved communication event could not be read.');
    return result;
  }

  async function exportAiLogs(filters={},options={}) {
    if (!configured) throw new Error('The server workspace is not configured.');
    if (!base.startsWith('/') || base.startsWith('//')) throw new Error('The API must use this website’s own origin.');
    const allowed=['businessId','runId','provider','callId','taskKey'];
    const query=allowed.filter(key=>filters[key]!==undefined&&filters[key]!==null&&filters[key]!=='').map(key=>encodeURIComponent(key)+'='+encodeURIComponent(String(filters[key]))).join('&');
    const controller=new AbortController(),cancel=()=>controller.abort();
    options.signal?.addEventListener('abort',cancel,{once:true});
    if(options.signal?.aborted)cancel();
    const timeout=setTimeout(()=>controller.abort(),120000);
    try {
      const response=await fetch(base+'/ai-logs/export'+(query?'?'+query:''),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'},signal:controller.signal});
      if(!response.ok){
        let description='';const reader=response.body?.getReader();
        if(reader){
          const chunks=[];let size=0;
          try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>8192){await reader.cancel();break;}chunks.push(item.value);}
            if(size<=8192){const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}const data=JSON.parse(new TextDecoder().decode(bytes));if(typeof data?.error==='string')description=data.error;}
          }catch(_){}finally{reader.releaseLock();}
        }
        const error=new Error(description||(response.status===401?'Sign in to export logs from this workspace.':'The log export could not be prepared. Try again.'));error.status=response.status;throw error;
      }
      if(!/^application\/json(?:\s*;|$)/i.test(response.headers?.get('content-type')||'')){try{await response.body?.cancel();}catch(_){}throw new Error('The server returned an unexpected export format. Refresh the app and try again.');}
      const disposition=response.headers?.get('content-disposition')||'';
      const encoded=/filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition),plain=/filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(disposition);
      let filename='';try{filename=encoded?decodeURIComponent(encoded[1]):plain?.[1]||plain?.[2]||'';}catch(_){}
      if(!/^BusinessEngine-ai-logs-[A-Za-z0-9._-]{1,100}\.json$/.test(filename))filename='BusinessEngine-ai-logs-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
      return {blob:await response.blob(),filename};
    }catch(error){
      if(error.name==='AbortError'&&!options.signal?.aborted)throw new Error('The log export took too long. Try again or select a project to export.');
      if(error instanceof TypeError)throw new Error('The server is unreachable. Check the connection and try exporting again.');
      throw error;
    }finally{clearTimeout(timeout);options.signal?.removeEventListener('abort',cancel);}
  }

  window.BusinessServer = {
    myWork(filters={}){const q=new URLSearchParams(Object.entries(filters).filter(([k,v])=>['projectId','kind','period','view','offset'].includes(k)&&v!==''&&v!==undefined));return request('/my-work?'+q);},
    crm(id,path='',body){return request('/businesses/'+encodeURIComponent(id)+'/crm'+(path?'/'+path:''),body===undefined?{}:{method:'POST',body});},
    uploadCrm(id,file,revision,replaceId){return request('/businesses/'+encodeURIComponent(id)+'/crm/materials/upload?'+new URLSearchParams({filename:file.name,revision,requestId:crypto.randomUUID(),...(replaceId?{replaceId}:{})}),{method:'POST',raw:file});},
    crmMaterialUrl(id,fileId){if(!configured||!base.startsWith('/')||base.startsWith('//'))throw new Error('Use the same-origin API.');return base+'/businesses/'+encodeURIComponent(id)+'/crm/materials/'+encodeURIComponent(fileId)+'/download';},
    projectKnowledge(id,path='',body){return request('/businesses/'+encodeURIComponent(id)+'/knowledge'+(path?'/'+path:''),body===undefined?{}:{method:'POST',body});},
    forge(id,path='',body){return request('/businesses/'+encodeURIComponent(id)+'/forge'+(path?'/'+path:''),body===undefined?{}:{method:'POST',body});},
    forgePilotFile(id,pilotId,format,revision,salesRevision){if(!['pdf','export'].includes(format)||!Number.isSafeInteger(revision)||revision<0||salesRevision!==undefined&&(!Number.isSafeInteger(salesRevision)||salesRevision<0))throw new Error('Choose a pilot report and saved revision.');return request('/businesses/'+encodeURIComponent(id)+'/forge/pilots/'+encodeURIComponent(pilotId)+'/'+format+'?revision='+revision+(salesRevision===undefined?'':'&salesRevision='+salesRevision),{binary:true});},
    projectFinance(id,path='',body){return request('/businesses/'+encodeURIComponent(id)+'/finance'+(path?'/'+path:''),body===undefined?{}:{method:'POST',body});},
    comparativePilots(id,path='',body,mode='blind'){return request('/businesses/'+encodeURIComponent(id)+'/pilots'+(path?'/'+path:'')+'?mode='+encodeURIComponent(mode),body===undefined?{}:{method:'POST',body});},
    comparativeReportUrl(id,pilotId,reportId){if(!configured||!base.startsWith('/')||base.startsWith('//'))throw new Error('Use the same-origin API.');return base+'/businesses/'+encodeURIComponent(id)+'/pilots/'+encodeURIComponent(pilotId)+'/reports/'+encodeURIComponent(reportId)+'/markdown?mode=operator';},
    projectOperations(id){return request('/businesses/'+encodeURIComponent(id)+'/operations');},
    saveProjectLimits(id,body){return request('/businesses/'+encodeURIComponent(id)+'/operations/limits',{method:'PUT',body});},
    saveProjectRate(id,body){return request('/businesses/'+encodeURIComponent(id)+'/operations/rates',{method:'POST',body});},
    exportProjectOperations(id){return request('/businesses/'+encodeURIComponent(id)+'/operations/export');},
    projectInsights(id){return request('/businesses/'+encodeURIComponent(id)+'/insights');},
    savedWork(id,offset=0){return request('/businesses/'+encodeURIComponent(id)+'/saved-work?offset='+encodeURIComponent(offset));},
    savedCheckpoint(id,item){return request('/businesses/'+encodeURIComponent(id)+'/saved-work/artifact?'+new URLSearchParams({runId:item.runId,key:item.key}));},
    savedArtifactUrl(id,item){if(!configured||!base.startsWith('/')||base.startsWith('//'))throw new Error('Use the same-origin API.');return base+'/businesses/'+encodeURIComponent(id)+'/saved-work/artifact?'+new URLSearchParams({runId:item.runId,ideaId:item.ideaId});},
    recordPilotObservation(id,body){return request('/businesses/'+encodeURIComponent(id)+'/pilot/events',{method:'POST',body});},
    exportPilot(id){return request('/businesses/'+encodeURIComponent(id)+'/pilot/export');},
    pitches(id){return request('/businesses/'+encodeURIComponent(id)+'/pitches');},
    requestPitch(id,kind,body){return request('/businesses/'+encodeURIComponent(id)+'/pitches/'+encodeURIComponent(kind)+'/requests',{method:'POST',body});},
    pitch(id,pitchId){return request('/businesses/'+encodeURIComponent(id)+'/pitches/'+encodeURIComponent(pitchId));},
    uploadStartingDocument(id,kind,file,revision){return request('/businesses/'+encodeURIComponent(id)+'/starting-documents?'+new URLSearchParams({kind,filename:file.name,revision}),{method:'POST',raw:file});},
    activateStartingPoint(id,expectedRevision){return request('/businesses/'+encodeURIComponent(id)+'/starting-point',{method:'POST',body:{expectedRevision}});},
    sales(id,path='',body){return request(`/businesses/${encodeURIComponent(id)}/sales${path?path.startsWith('?')?path:'/'+path:''}`,body===undefined?{}:{method:'POST',body});},
    marketing(id,path='',body){return request(`/businesses/${encodeURIComponent(id)}/marketing${path?'/'+path:''}`,body===undefined?{}:{method:'POST',body});},
    configured, bootstrap, workspace, savedEvaluation, loadEvaluation, reportUrl, loadReport, aiLogs, aiLog, exportAiLogs,
    save(record) {
      return record.revision === undefined
        ? request('/businesses', {method: 'POST', body: {record}})
        : request(`/businesses/${encodeURIComponent(record.id)}`, {method: 'PUT', body: {record, expectedRevision: record.revision}});
    },
    stage(id, stage, action, expectedRevision) { return request(`/businesses/${encodeURIComponent(id)}/stages/${stage}/${action}`, {method: 'POST', body: expectedRevision === undefined ? {} : {expectedRevision}}); },
    archiveProject(id,archived,expectedRevision) { return request(`/businesses/${encodeURIComponent(id)}/archive`,{method:'POST',body:{archived,expectedRevision}}); },
    async deleteProject(id, expectedRevision) {
      const result = await request(`/businesses/${encodeURIComponent(id)}`, {method:'DELETE',body:{expectedRevision}});
      if (result?.deletedId !== id) throw new Error('The server did not confirm which project was deleted. Refresh your workspace before trying again.');
      evaluationVersions.set(id, (evaluationVersions.get(id) || 0) + 1);
      for (const cache of [evaluations,pendingEvaluations]) for (const key of cache.keys()) if (key.startsWith(id + ':')) cache.delete(key);
      return result;
    },
    launch(id) { return request(`/businesses/${encodeURIComponent(id)}/launch`, {method: 'POST', body: {}}); }
  };
})();
