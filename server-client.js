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
        headers: options.body === undefined ? {Accept: 'application/json'} : {Accept: 'application/json', 'Content-Type': 'application/json'},
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal
      });
      let data;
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

  window.BusinessServer = {
    configured, bootstrap, workspace, savedEvaluation, loadEvaluation, reportUrl, loadReport, aiLogs, aiLog,
    save(record) {
      return record.revision === undefined
        ? request('/businesses', {method: 'POST', body: {record}})
        : request(`/businesses/${encodeURIComponent(record.id)}`, {method: 'PUT', body: {record, expectedRevision: record.revision}});
    },
    stage(id, stage, action, expectedRevision) { return request(`/businesses/${encodeURIComponent(id)}/stages/${stage}/${action}`, {method: 'POST', body: expectedRevision === undefined ? {} : {expectedRevision}}); },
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
