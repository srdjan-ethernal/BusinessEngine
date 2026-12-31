import {OpenAIRequestError,safeSourceUrl} from './openai-client.mjs';
import {schemaIssues} from './schema-issues.mjs';
const text=(minLength=10,maxLength=1800)=>({type:'string',minLength,maxLength});
const number=(minimum=0,maximum=1e9)=>({type:'number',minimum,maximum});
const list=(items,minItems=1,maxItems=8)=>({type:'array',items,minItems,maxItems});
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const gtmSchema=object({
  positioning:text(80,2500),region:text(3,300),regionRationale:text(40),
  icp:object({profile:text(50),decisionMaker:text(10,500),buyingTriggers:list(text()),qualificationCriteria:list(text())}),
  customerBase:object({estimatedAccounts:number(1),reachableAccounts:number(1),methodology:text(80,2500),assumptions:list(text(),2),sourceIds:list(text(2,20),1,12)}),
  competition:list(object({name:text(2,150),offer:text(),pricingEvidence:text(20,1000),differentiation:text(),sourceIds:list(text(2,20),1,6)}),2,6),
  pricing:object({currency:{type:'string',enum:['EUR']},rationale:text(50),assumptions:list(text(),2)}),
  catalogue:list(object({sku:text(2,40),name:text(3,160),description:text(30,1400),unit:text(2,100),price:number(.01,1e8),variableCost:number(0,1e8)}),1,6),
  channels:list(object({channel:{type:'string',enum:['website','email','social','partnerships','direct sales','events','paid search']},audience:text(),approach:text(40),budgetEur:number(0,1e8),successMetric:text(15,700)}),3,7),
  website:object({headline:text(5,160),subheading:text(30,700),benefits:list(text(),3,6),callToAction:text(3,160),faq:list(object({question:text(),answer:text(30)}),3,6)}),
  emailSequence:list(object({day:{type:'integer',minimum:1,maximum:90},subject:text(5,180),body:text(80,2500)}),3,5),
  social:object({platform:text(3,80),bio:text(30,500),posts:list(text(50,1500),3,5)}),
  roadmap:list(object({period:text(3,100),action:text(30),owner:text(3,150),budgetEur:number(0,1e8),deliverable:text(20),successCriterion:text(20)}),3,8),
  risks:list(object({risk:text(15),mitigation:text(25)}),3,8),
  dataGaps:list(text()),sourceIds:list(text(2,20),2,18)
});
export function inheritedPmfSources(record,idea,dossierSources=[]){
  if(!['openai','gemini','munito'].includes(record.results?.[1]?.provider))return [];
  const referenced=new Set(idea.plan?.sourceIds||[]),byId=new Map();
  for(const source of [...(record.results?.[1]?.research?.sources||[]),...dossierSources]){
    const url=safeSourceUrl(source?.url);if(!referenced.has(source?.id)||! /^(?:S\d{3}|P\d{3}S\d{2}|W00[1-4])$/.test(source.id)||!url||byId.has(source.id))continue;
    if(source.id.startsWith('P')&&!source.id.startsWith('P'+String(idea.id??idea.plan?.id).padStart(3,'0')+'S'))continue;
    const website=source.id.startsWith('W');
    byId.set(source.id,{id:source.id,url,title:((website?'Project website · ':'PMF evidence · ')+String(source.title||url)).slice(0,300),originStage:website?0:1,...(website?{kind:'project-website'}:{}),...(source.retrievedAt?{retrievedAt:source.retrievedAt}:{})});
  }
  return [...byId.values()];
}
export function gtmSchemaFor(sources,forgeVenture=null){
  const schema=structuredClone(gtmSchema),ids=[...new Set(sources.map(source=>source.id))];
  for(const list of [schema.properties.sourceIds,schema.properties.customerBase.properties.sourceIds,schema.properties.competition.items.properties.sourceIds])list.items={...list.items,enum:ids};
  if(forgeVenture){schema.properties.catalogue.minItems=4;schema.properties.catalogue.maxItems=4;schema.properties.catalogue.items.properties.unit={type:'string',enum:['paid pilot','annual subscription']};schema.properties.channels.minItems=1;schema.properties.channels.maxItems=1;schema.properties.channels.items.properties.channel.enum=['linkedin'];schema.properties.emailSequence.minItems=0;schema.properties.emailSequence.maxItems=0;schema.properties.social.properties.platform={type:'string',enum:['LinkedIn']};}
  return schema;
}
export function gtmValidationIssues(data,sources,capital,forgeVenture=null){
  const structural=schemaIssues(data,forgeVenture?gtmSchemaFor(sources,forgeVenture):gtmSchema);if(structural.length)return structural.map(issue=>({...issue,reason:'invalid_schema'}));
  const issues=[];
  const ids=new Set(sources.map(source=>source.id));
  for(const [path,references] of [['$.sourceIds',data.sourceIds],['$.customerBase.sourceIds',data.customerBase.sourceIds],...data.competition.map((item,index)=>['$.competition['+index+'].sourceIds',item.sourceIds])])if(references.some(id=>!ids.has(id)))issues.push({path,reason:'gtm_sources',message:'The GTM strategy cites evidence that was not retrieved for this plan.'});
  if(data.customerBase.reachableAccounts>data.customerBase.estimatedAccounts)issues.push({path:'$.customerBase',reason:'gtm_customers',message:'Reachable customers exceed the estimated target market.'});
  if(new Set(data.catalogue.map(item=>item.sku.toLowerCase())).size!==data.catalogue.length)issues.push({path:'$.catalogue',reason:'gtm_catalogue',message:'Product catalogue SKUs must be unique.'});
  if(forgeVenture){const expected=[['FORGE-PILOT',forgeVenture.paidPilot.grossPriceEur,'paid pilot'],...forgeVenture.annualTiers.map(t=>['FORGE-'+t.id.toUpperCase(),t.annualPriceEur,'annual subscription'])];if(expected.some(([sku,price,unit])=>!data.catalogue.some(c=>c.sku===sku&&c.price===price&&c.unit===unit)))issues.push({path:'$.catalogue',reason:'forge_catalogue',message:'Use the paid pilot and exactly three annual tiers with the plan’s original prices and SKUs.'});}
  const missingChannels=(forgeVenture?['linkedin']:['website','email','social']).filter(channel=>!data.channels.some(item=>item.channel===channel));
  if(missingChannels.length)issues.push({path:'$.channels',reason:'gtm_channels',message:'The GTM strategy must include website, email and social channels.',missingChannels});
  for(const [path,items] of [['$.channels',data.channels],['$.roadmap',data.roadmap]])if(items.reduce((sum,item)=>sum+item.budgetEur,0)>capital)issues.push({path,reason:'gtm_budget',message:'The GTM acquisition budget exceeds the project capital.'});
  return issues;
}
export function validateGtm(data,sources,capital,forgeVenture=null){
  const issues=gtmValidationIssues(data,sources,capital,forgeVenture);
  if(issues.length){const error=new OpenAIRequestError(issues[0].message,'validation');error.reason=issues[0].reason;error.validationIssues=issues;throw error;}
  return data;
}
