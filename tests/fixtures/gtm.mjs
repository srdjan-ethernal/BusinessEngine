import {forgeCatalogue} from '../../server/forge-policy.mjs';
import {gtmSchema} from '../../server/gtm-spec.mjs';
export function schemaValue(schema){
  if(schema.enum)return schema.enum[0];
  if(schema.type==='object')return Object.fromEntries(Object.entries(schema.properties).map(([key,value])=>[key,schemaValue(value)]));
  if(schema.type==='array')return Array.from({length:schema.minItems||1},()=>schemaValue(schema.items));
  if(schema.type==='number'||schema.type==='integer')return schema.minimum||1;
  return 'Evidence-informed pilot planning with explicit customer validation assumptions. '.repeat(1+Math.ceil((schema.minLength||10)/60)).slice(0,Math.max(90,schema.minLength||10));
}
export function strategy(id=1){
  const g=schemaValue(gtmSchema),sourceIds=['G'+String(id).padStart(3,'0')+'S01','G'+String(id).padStart(3,'0')+'S02'];
  g.region='Europe';g.regionRationale='Begin with manufacturing clusters where pilot installations can be supported locally.';
  g.positioning='A modular robotic inspection pilot for small manufacturers, combining a measured feasibility trial with installation and support.';
  g.icp.profile='European manufacturers with 20–250 employees and repetitive quality inspection workloads.';
  g.icp.decisionMaker='Operations manager with support from the engineering lead.';
  g.customerBase={estimatedAccounts:12000,reachableAccounts:200,methodology:'Estimate 12,000 qualifying manufacturers from public industry data; a founder-led initial campaign can reach an assumed 200 accounts in 90 days.',assumptions:['Reachable accounts are an estimate, not verified leads.','Manufacturer size bands and inspection demand require customer validation.'],sourceIds};
  g.competition=g.competition.map((item,index)=>({...item,name:['Universal Robots','ABB Robotics'][index],sourceIds:[sourceIds[index]]}));
  g.catalogue=[{sku:'PILOT-01',name:'Robotic inspection pilot',description:'An on-site inspection feasibility study and supervised robotic pilot.',unit:'pilot installation',price:5000,variableCost:2500}];
  g.channels=g.channels.map((item,index)=>({...item,channel:['website','email','social'][index],budgetEur:1000}));
  g.website.headline='Test robotic inspection on your production line';g.website.subheading='Start with a measured pilot before committing to a full production installation.';g.website.callToAction='Request a feasibility conversation';
  g.emailSequence=g.emailSequence.map((item,index)=>({...item,day:index*4+1,subject:'A measured inspection pilot for your production line'}));
  g.social.platform='LinkedIn';g.roadmap=g.roadmap.map((item,index)=>({...item,period:['Days 1–30','Days 31–60','Days 61–90'][index],owner:'Founder',budgetEur:1000}));
  g.sourceIds=sourceIds;return g;
}
export const brief={name:'Robot inspection pilot',industry:'Robotics and automation',capital:100000,roi:18,region:'Europe',advantages:'Engineering experience',linkedin:'',website:'',notes:'Develop inspection pilots for manufacturing SMEs.',planCount:1,agentIds:['gtm','finance']};
export function pmfOutput(count=1){
  const ideas=Array.from({length:count},(_,index)=>({id:index+1,name:'Robot inspection pilot '+(index+1),score:80,price:5000,investment:20000,monthlyCash:1000,plan:{id:index+1,name:'Robot inspection pilot '+(index+1),problem:'Repetitive quality inspection',solution:'Supervised robotic inspection pilot',targetCustomer:'Manufacturing SMEs',businessModel:'Installation and support',financials:{price:5000},sourceIds:['S001','S002']}}));
  return {stage:1,provider:'openai',generatedAt:'2026-12-09T10:00:00Z',ideas,selectedIds:ideas.slice(0,Math.ceil(count/2)).map(idea=>idea.id),evaluations:Object.fromEntries(ideas.map(idea=>[idea.id,brief.agentIds.map(id=>({id,score:80,reasoning:'Saved PMF review'}))])),research:{sources:[]}};
}
export function mockGtmClient({calls=[],fail,provider='openai',mutate}={}){
  return {ready:true,async request(options){
    const input=JSON.parse(options.input[1].content);calls.push({kind:options.kind,input,options});
    if(fail?.(options,input))throw Object.assign(new Error('Temporary capacity failure'),{code:'capacity'});
    const reservationId=await options.beforeRequest({estimatedInputTokens:100,maxOutputTokens:200,webSearch:options.webSearch});
    await options.onEvent?.({event:'request_started',callId:'call-'+calls.length,provider,model:options.model});
    await options.onUsage({reservationId,inputTokens:100,outputTokens:200,totalTokens:300,webSearchCalls:options.webSearch?1:0});
    let data,sources=[];
    if(options.kind==='gtm_research'){
      sources=[{url:'https://example.org/industry',title:'Public industry statistics'},{url:'https://example.org/pricing',title:'Competitor public offers'}];
      data={summary:'Public evidence informs the pilot strategy while customer demand remains unvalidated.',findings:sources.map(source=>({claim:'Public market evidence supports testing this segment with a limited pilot.',sourceUrls:[source.url]})),gaps:['Customer willingness to pay needs interviews.'],queries:['European manufacturing inspection robotics']};
    }else if(options.kind==='gtm_strategy'){data=strategy(input.plan.id);if(options.schema.properties.channels.items.properties.channel.enum.includes('linkedin')){data.catalogue=forgeCatalogue(input.plan.forgeVenture).map(i=>({...i,variableCost:0}));data.channels=[{...data.channels[0],channel:'linkedin'}];data.emailSequence=[];data.social.platform='LinkedIn';}}
    else data={ratings:input.plans.map(idea=>({ideaId:idea.id,score:input.agent.id==='finance'?Math.min(95,60+idea.id):80+idea.id/10,reasoning:'The saved evidence supports a small pilot, but willingness to pay and reachable customers remain assumptions requiring validation.',evidence:['Customer counts remain planning estimates.'],sourceIds:[idea.gtm.sourceIds[0]],next:'Interview five manufacturing decision makers before launching.'}))};
    mutate?.(data,options,input);
    return {data,sources,model:options.model||'test-model',usage:{inputTokens:100,outputTokens:200,totalTokens:300},responseId:'response-'+calls.length};
  }};
}
