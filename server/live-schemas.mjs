import {withForgePlanSchema} from './forge-policy.mjs';
const string=(minLength=1,maxLength=1800)=>({type:'string',minLength,maxLength});
const number=(minimum=0,maximum=1e12)=>({type:'number',minimum,maximum});
const integer=(minimum,maximum)=>({type:'integer',minimum,maximum});
const array=(items,minItems=1,maxItems=20)=>({type:'array',items,minItems,maxItems});
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const researchSchema=object({summary:string(50,3000),findings:array(object({claim:string(20,1000),sourceUrls:array(string(5,4000),1,6)}),2,8),gaps:array(string(10,600),1,8),queries:array(string(3,400),1,8)});
export const conceptsSchema=object({concepts:array(object({id:integer(1,100),name:string(5,160),segment:string(5,300),oneLine:string(30,700)}),100,100)});
export const planSchema=object({
  id:integer(1,100),name:string(5,160),executiveSummary:string(100,3000),problem:string(40,2000),solution:string(40,2000),
  targetCustomer:string(20,1200),marketOpportunity:string(40,2000),businessModel:string(30,1500),competition:string(40,2000),
  technology:string(30,1500),goToMarket:string(40,2000),
  implementation:array(object({milestone:string(10,500),weeks:integer(1,156),owner:string(3,160)}),3,8),
  raci:array(object({activity:string(10,350),responsible:string(3,160),accountable:string(3,160),consulted:string(3,250),informed:string(3,250)}),3,8),
  financials:object({initialInvestment:number(1,1e8),price:number(.01,1e8),variableCostPerUnit:number(0,1e8),monthlyFixedCosts:number(0,1e8),expectedMonthlyUnits:number(0,1e8),assumptions:array(string(20,800),3,10)}),
  risks:array(object({risk:string(15,700),mitigation:string(20,900)}),3,8),
  validationExperiments:array(object({hypothesis:string(20,700),test:string(30,1000),successCriterion:string(15,500)}),2,6),
  sourceIds:array(string(2,20),2,12),dataGaps:array(string(10,700),1,10)
});
export const plansSchema=object({plans:array(planSchema,5,5)});
export const ratingsSchema=object({ratings:array(object({ideaId:integer(1,100),score:number(0,100),reasoning:string(80,2500),evidence:array(string(20,1000),1,6),sourceIds:array(string(2,20),1,8),next:string(20,1000)}),10,10)});
const counted=(schema,key,count)=>({...schema,properties:{...schema.properties,[key]:{...schema.properties[key],minItems:count,maxItems:count}}});
export const conceptsSchemaFor=count=>counted(conceptsSchema,'concepts',count);
export const plansSchemaFor=(count,forge=false)=>{
  const result=counted(plansSchema,'plans',count);
  if(count===1)result.properties.plans={...result.properties.plans,items:{...planSchema,properties:{...planSchema.properties,name:string(1,160)}}};
  return forge?withForgePlanSchema(result):result;
};
export const ratingsSchemaFor=count=>counted(ratingsSchema,'ratings',count);
