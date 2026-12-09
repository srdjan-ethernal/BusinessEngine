import {OpenAIRequestError,validateSchema} from './openai-client.mjs';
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
export function validateGtm(data,sources,capital){
  validateSchema(data,gtmSchema);
  const fail=message=>{throw new OpenAIRequestError(message,'validation');};
  const ids=new Set(sources.map(source=>source.id));
  for(const references of [data.sourceIds,data.customerBase.sourceIds,...data.competition.map(item=>item.sourceIds)])if(references.some(id=>!ids.has(id)))fail('The GTM strategy cites evidence that was not retrieved for this plan.');
  if(data.customerBase.reachableAccounts>data.customerBase.estimatedAccounts)fail('Reachable customers exceed the estimated target market.');
  if(new Set(data.catalogue.map(item=>item.sku.toLowerCase())).size!==data.catalogue.length)fail('Product catalogue SKUs must be unique.');
  if(!['website','email','social'].every(channel=>data.channels.some(item=>item.channel===channel)))fail('The GTM strategy must include website, email and social channels.');
  for(const items of [data.channels,data.roadmap])if(items.reduce((sum,item)=>sum+item.budgetEur,0)>capital)fail('The GTM acquisition budget exceeds the project capital.');
  return data;
}
