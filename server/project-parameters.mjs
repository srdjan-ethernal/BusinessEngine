import {agentDefinitions} from './engine.mjs';

export function projectAgentIds(params={},available=agentDefinitions){
  const catalog=available.map(agent=>agent.id),ids=params.agentIds===undefined?catalog:params.agentIds;
  if(!Array.isArray(ids)||!ids.length||ids.length>catalog.length||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!catalog.includes(id)))throw new Error('Choose at least one of the available review agents.');
  return catalog.filter(id=>ids.includes(id));
}
export const INNOVATION_LEVELS={
  standard:'Established, proven business models using familiar products, services and delivery methods.',
  incremental:'Practical incremental improvements to an established offer, process or customer experience.',
  innovative:'Meaningfully differentiated offers or business models with identifiable customer benefits.',
  disruptive:'Alternative economics or delivery models that challenge established approaches, with adoption risks made explicit.',
  breakthrough:'Ambitious technical or business advances whose feasibility and evidence gaps require explicit validation.',
  new_category:'Potentially new market categories requiring clear explanations of customer education, adoption and category-creation risk.'
};
export const IDEA_DIVERSITIES={
  concentrated:'Concentrate on one customer problem and a narrow customer group. Produce 100 distinct substantive variations in offer, delivery, pricing or implementation; avoid cosmetic renamings.',
  focused:'Explore closely related customer problems and adjacent niches around a coherent opportunity. Produce 100 distinct proposals.',
  balanced:'Balance depth and breadth across related customer problems and segments. Produce 100 distinct proposals.',
  broad:'Explore multiple customer segments, customer problems and commercial approaches across the chosen industry. Produce 100 distinct proposals.',
  wide:'Explore widely across customer segments and the industry value chain, including different offers, delivery models and business models. Produce 100 distinct proposals.'
};
export const DEFAULT_PLAN_COUNT=100;
export function projectPlanCount(params={}){
  const count=params.planCount===undefined?(params.forgePolicyVersion===1?10:DEFAULT_PLAN_COUNT):params.planCount;
  if(!Number.isInteger(count)||count<1||count>100)throw new Error('Choose a whole number of business plans from 1 to 100.');
  if(params.forgePolicyVersion===1&&count>10)throw new Error('FORGE starts with 1–10 business plans. The default funnel is 10 → 6 → 4 → 2.');
  return count;
}
export const projectFunnelCount=(params,stage)=>{const count=projectPlanCount(params);return Math.max(1,Math.ceil(count*(params.forgePolicyVersion===1?[1,.6,.4,.2][stage-1]:1/2**(stage-1))));};
export const survivingCount=count=>Math.max(1,Math.ceil(count/2));
export function canonicalBrief(params){
  const result={...params};
  if(result.startStep===undefined||result.startStep===2)delete result.startStep;
  if(!result.businessPlanId)delete result.businessPlanId;if(!result.gtmDocumentId)delete result.gtmDocumentId;
  if(result.innovationLevel===undefined||result.innovationLevel==='standard')delete result.innovationLevel;
  if(result.ideaDiversity===undefined||result.ideaDiversity==='balanced')delete result.ideaDiversity;
  if(result.planCount===undefined||result.planCount===DEFAULT_PLAN_COUNT)delete result.planCount;
  if(result.agentIds!==undefined){const ids=projectAgentIds(result);if(ids.length===agentDefinitions.length)delete result.agentIds;else result.agentIds=ids;}
  return result;
}
export function ideationSettings(params){
  const innovationLevel=params.innovationLevel||'standard',ideaDiversity=params.ideaDiversity||'balanced';
  const planCount=projectPlanCount(params);
  if(!Object.hasOwn(INNOVATION_LEVELS,innovationLevel)||!Object.hasOwn(IDEA_DIVERSITIES,ideaDiversity))throw new Error('Unsupported project ideation settings');
  return {innovationLevel,innovationDescription:INNOVATION_LEVELS[innovationLevel],ideaDiversity,diversityDescription:planCount===1?'Develop only the founder’s own business idea from the project name and notes. Do not generate alternative businesses.':IDEA_DIVERSITIES[ideaDiversity].replaceAll('100 distinct',planCount+' distinct'),
    generationDirective:'Respect the requested novelty and diversity while staying inside the chosen industry, region, founder constraints and capital budget. '+(planCount===1?'Expand only the founder’s own idea from the project name and notes, preserving its identity. Do not replace it with another idea. ':'Use the founder’s idea and notes as the starting point for the requested proposals. ')+'Novelty is a design target, never proof of originality, technical feasibility, demand or returns. Mark unproven claims and validation needs explicitly.',
    evaluationDirective:'Assess each proposal against the requested novelty level and the intended diversity of the full portfolio. Do not automatically reward innovation or penalize a proven standard model. Judge customer value, evidence, feasibility, economics and fit; identify unsupported novelty claims and adoption risks.'};
}
export function publicIdeationKeywords(params){
  const innovation={incremental:'incremental improvement',innovative:'differentiated innovation',disruptive:'disruptive business models',breakthrough:'breakthrough technology',new_category:'new market category'};
  const diversity={concentrated:'one customer problem variants',focused:'related customer niches',broad:'multiple customer segments',wide:'industry value chain opportunities'};
  return [innovation[params.innovationLevel],diversity[params.ideaDiversity]].filter(Boolean).join(' ');
}
// Proposal labels are model-generated from the full brief. Exclude tokens from
// private founder fields before using a label in an external search query.
export function publicPlanSearchTerms(params,plan){
  const tokens=value=>String(value||'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_]+/gu)||[];
  const publicTokens=new Set(tokens(params.industry+' '+params.region));
  const privateTokens=new Set(tokens([params.name,params.advantages,params.notes,params.linkedin,params.website,params.capital,params.forgeOperatingModel?JSON.stringify(params.forgeOperatingModel):''].join(' ')).filter(token=>!publicTokens.has(token)));
  return [...new Set(tokens(plan.name).filter(token=>token.length>=3&&!/^\d+$/.test(token)&&!privateTokens.has(token)))].join(' ').slice(0,80);
}
