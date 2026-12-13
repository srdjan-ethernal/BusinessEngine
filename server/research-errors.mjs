// Public diagnostics use fixed messages and internal task IDs only. Provider
// bodies, prompts, credentials and arbitrary exception text never reach the UI.
const names={openai:'OpenAI',gemini:'Gemini',munito:'Munito',simulation:'The model provider'};
const areas=['Demand and market size','Customers and unmet problems','Competitors and alternatives','Pricing and unit costs','Technology and implementation','Regulation and compliance','Funding and capital requirements','Acquisition and go-to-market'];
const codes=new Set(['budget','dossier_pdf','configuration','model_configuration','model_unavailable','search_configuration','search_unavailable','rate_limit','quota','capacity','http','validation','incomplete','invalid_response','missing_sources','refusal','timeout','network','communication_log']);
const chapterIds=new Set('executive_summary founder_fit customer_problem customer_segments market_sizing market_dynamics customer_validation competitors positioning offer business_model unit_economics technology operations go_to_market implementation team budget forecast risks scenarios due_diligence'.split(' '));
const reasons=new Set(['pdf_source','output_limit','invalid_json','invalid_citation','citation_repair_exhausted','invalid_schema','chapter_length','gtm_sources','gtm_channels','gtm_customers','gtm_catalogue','gtm_budget']);
function taskLabel(key){
  let gtm=/^gtm:(research|strategy):([1-9]\d{0,2})$/.exec(key||'');
  if(gtm&&Number(gtm[2])<=100)return `GTM ${gtm[1]==='research'?'market research':'strategy'} for proposal ${Number(gtm[2])}`;
  gtm=/^gtm:evaluation:[a-z][a-z0-9_-]{0,63}:([0-9])$/.exec(key||'');
  if(gtm)return `GTM agent assessments, batch ${Number(gtm[1])+1}`;
  const catalogue=/^marketing:catalogue:([1-9]\d{0,2})$/.exec(key||'');if(catalogue&&Number(catalogue[1])<=100)return `Reading uploaded GTM catalogue for proposal ${Number(catalogue[1])}`;
  let marketing=/^marketing:assets:([1-9]\d{0,2})(?::existing)?$/.exec(key||'');if(marketing&&Number(marketing[1])<=100)return `Marketing website and campaign for proposal ${Number(marketing[1])}`;
  marketing=/^marketing:evaluation:[a-z][a-z0-9_-]{0,63}:([0-4])$/.exec(key||'');if(marketing)return `Marketing agent assessments, batch ${Number(marketing[1])+1}`;
  if(key==='concepts')return 'Creating 100 business concepts';
  let match=/^research:([0-7])$/.exec(key||'');if(match)return `Research area ${Number(match[1])+1}/8: ${areas[Number(match[1])]}`;
  match=/^plans:(\d{1,2})$/.exec(key||'');if(match&&Number(match[1])<20)return `Writing plans ${Number(match[1])*5+1}–${Number(match[1])*5+5}`;
  match=/^plan-research:(\d{1,3})$/.exec(key||'');if(match&&Number(match[1])>=1&&Number(match[1])<=100)return `Market research for proposal ${Number(match[1])}`;
  const chapter=/^dossier:([1-9]\d{0,2}):([0-3]):chapter:([a-z_]+)$/.exec(key||'');if(chapter&&Number(chapter[1])<=100&&chapterIds.has(chapter[3]))return `Proposal ${Number(chapter[1])}, chapter: ${chapter[3].replaceAll('_',' ')}`;
  match=/^dossier:([1-9]\d{0,2}):pdf$/.exec(key||'');if(match&&Number(match[1])<=100)return `PDF rendering and storage for proposal ${Number(match[1])}`;
  match=/^dossier:(\d{1,3}):([0-3])$/.exec(key||'');if(match&&Number(match[1])>=1&&Number(match[1])<=100)return `Proposal ${Number(match[1])}, document part ${Number(match[2])+1}/4`;
  match=/^evaluation:[a-z][a-z0-9_-]{0,63}:([0-9])$/.exec(key||'');if(match)return `Agent assessments for proposals ${Number(match[1])*10+1}–${Number(match[1])*10+10}`;
  return null;
}
export function publicResearchError(error,{provider='openai',configurationMessage}={}){
  const name=error?.provider==='tavily'?'Tavily':names[provider]||'The model provider';
  if(error?.code==='budget')return 'Research reached a project-wide or per-run request/token budget. Review Usage and limits and the server run settings before resuming.';
  if(error?.code==='communication_log')return 'The AI communication log could not be saved. Check the server database before resuming; completed work is preserved.';
  if(error?.code==='dossier_pdf'&&error.reason==='pdf_source')return 'The PDF source registry contains an unsupported or unavailable reference. Saved chapters are preserved; update the application and resume PDF creation.';
  if(error?.code==='dossier_pdf')return 'The PDF could not be formatted. Check project text or resume to rewrite the failed chapter.';
  if(error?.provider==='tavily'){
    if(error.code==='rate_limit')return 'Tavily search quota or rate limit was reached. Resume later.';
    if(error.code==='search_configuration')return 'Configure a valid TAVILY_API_KEY on the server before resuming source research.';
    if(error.code==='http')return 'Tavily source search could not finish. Resume later to retry.';
  }
  if(error?.code==='configuration')return configurationMessage||'Check the model API key and research settings on the server.';
  if(['model_configuration','model_unavailable'].includes(error?.code))return 'Research provider, model or agent team changed, or the model is unavailable. Update the server settings and restart '+(error?.researchStage===3||error?.researchTaskKey?.startsWith('marketing:')?'Marketing.':error?.researchStage===2||error?.researchTaskKey?.startsWith('gtm:')?'Go-To-Market.':'Product Market Fit.');
  if(['search_configuration','search_unavailable'].includes(error?.code))return `${name} source search is unavailable. Check the search provider and API key on the server before resuming.`;
  if(['rate_limit','quota'].includes(error?.code))return `${name} account quota or rate limit was reached. Resume later.`;
  if(error?.code==='capacity')return `${name} has no available capacity. Completed work is saved; resume later.`;
  if(error?.code==='http'&&[401,403].includes(error?.status))return `${name} API key was rejected. Update it on the server.`;
  if(error?.reason==='output_limit')return `${name} reached the response length limit before finishing. Resume retries this task with a larger, bounded response allowance; completed tasks stay saved.`;
  if(error?.reason==='citation_repair_exhausted')return `${name} repeatedly returned invalid chapter citations despite correction instructions. Automatic retries are stopped to avoid further token use. Review AI logs; use Resume to try again. Completed work is preserved.`;
  if(error?.reason==='invalid_citation')return `${name} cited a source outside the retrieved evidence. The unfinished response was rejected; saved research is preserved.`;
  if(error?.reason==='invalid_json'||error?.code==='invalid_response')return `${name} returned incomplete or invalid JSON. The unfinished response was not saved. Resume to retry this task.`;
  if(error?.reason==='chapter_length')return `${name} previously rejected a chapter for its length. That restriction has been removed. Resume continues from saved work.`;
  if(error?.reason==='gtm_sources')return 'The GTM draft cites an identifier outside this proposal’s verified PMF/GTM evidence. Saved research is preserved; resume corrects the draft.';
  if(error?.reason==='gtm_channels')return 'The GTM draft is missing a required website, email or social channel. The draft is saved; resume requests the missing channels.';
  if(error?.reason==='gtm_customers')return 'The GTM draft estimates more reachable customers than its target market. The draft is saved for correction.';
  if(error?.reason==='gtm_catalogue')return 'The GTM draft has duplicate product SKUs. The draft is saved for correction.';
  if(error?.reason==='gtm_budget')return 'The GTM draft exceeds the saved project capital. The draft is saved for correction; the budget constraint remains in force.';
  if(error?.code==='validation')return `${name} returned an answer that did not meet the required format or evidence checks. The unfinished response was not saved. Resume to retry this task.`;
  if(error?.code==='missing_sources')return `${name} returned insufficient usable source evidence. Resume to retry the unfinished research.`;
  if(error?.code==='incomplete')return `${name} did not finish its response. Resume to retry the unfinished task.`;
  if(error?.code==='refusal')return `${name} declined this request. Check the project brief before resuming.`;
  if(error?.code==='timeout')return `${name} did not respond before the time limit. Resume to retry the unfinished task.`;
  if(error?.code==='network')return `${name} could not be reached. Resume when the connection is restored.`;
  if(error?.code==='http')return `${name} could not complete the request. Resume when the service is available.`;
  return 'The evaluation could not finish. Resume the stage to retry.';
}
export function researchFailure(error,{provider,occurredAt,previous,configurationMessage}={}){
  const label=taskLabel(error?.researchTaskKey),code=codes.has(error?.code)?error.code:'unknown',reason=reasons.has(error?.reason)?error.reason:null;
  const key=label?error.researchTaskKey:null;
  const attempts=previous?.taskKey===key&&previous?.code===code&&previous?.reason===reason?Math.min(10000,(Number.isInteger(previous.attempts)?Math.max(0,previous.attempts):0)+1):1;
  return {provider:Object.hasOwn(names,provider)?provider:'unknown',code,reason,taskKey:key,taskLabel:label||'Finishing the current research step',occurredAt,message:publicResearchError(error,{provider,configurationMessage}),attempts};
}
