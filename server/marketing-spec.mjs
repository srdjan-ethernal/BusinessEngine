import {OpenAIRequestError,validateSchema} from './openai-client.mjs';
export const SOCIAL_PLATFORMS=['linkedin','facebook','instagram','x','tiktok','youtube'];
const string=(minLength=5,maxLength=1200)=>({type:'string',minLength,maxLength});
const array=(items,minItems,maxItems=minItems)=>({type:'array',items,minItems,maxItems});
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const marketingSchema=object({
  website:object({brandName:string(2,100),seoTitle:string(10,70),seoDescription:string(40,170),headline:string(10,150),subheading:string(40,700),callToAction:string(3,80),about:string(80,1800),benefits:array(object({title:string(5,80),description:string(30,500)}),3,6),process:array(object({title:string(5,80),description:string(30,500)}),3,5),faq:array(object({question:string(10,200),answer:string(25,700)}),3,6)}),
  objective:string(40,1000),successCriteria:array(string(20,500),3,6),
  posts:array(object({platform:{type:'string',enum:SOCIAL_PLATFORMS},day:{type:'integer',minimum:1,maximum:30},title:string(5,90),text:string(30,1800),mediaBrief:string(30,1000),videoScript:string(0,2500)}),18)
});
export const existingMarketingSchema=object({
 objective:marketingSchema.properties.objective,successCriteria:marketingSchema.properties.successCriteria,posts:marketingSchema.properties.posts,
 websiteRecommendations:array(object({area:string(3,100),observation:string(20,600),recommendation:string(20,800),priority:{type:"string",enum:["high","medium","low"]}}),3,8)
});
export function marketingSchemaFor(existing=false,forge=false){const schema=structuredClone(existing?existingMarketingSchema:marketingSchema);if(forge){schema.properties.posts.minItems=3;schema.properties.posts.maxItems=3;schema.properties.posts.items.properties.platform.enum=['linkedin'];schema.properties.posts.items.properties.videoScript.minLength=80;}return schema;}
export function validateMarketing(data,schema=marketingSchema){
  validateSchema(data,schema);
  for(const platform of schema.properties.posts.items.properties.platform.enum)if(data.posts.filter(post=>post.platform===platform).length!==3)throw new OpenAIRequestError('Prepare three posts for each of the six selected networks.','validation');
  if(data.posts.some(post=>post.platform==='x'&&[...post.text].length>230))throw new OpenAIRequestError('X captions must leave room for the campaign link.','validation');
  if(data.posts.some(post=>(schema.properties.posts.items.properties.videoScript.minLength>=80||['youtube','tiktok'].includes(post.platform))&&post.videoScript.length<80))throw new OpenAIRequestError('Video networks require a usable video script.','validation');
  if(Buffer.byteLength(JSON.stringify(data))>65000)throw new OpenAIRequestError('The marketing package is too large. Resume for a more concise package.','validation');
  return data;
}
export function marketingCandidates(record){
  const result=record.results?.[2],ids=result?.selectedIds;
  if(!(['openai','gemini','munito'].includes(result?.provider)||result?.provider==='uploaded'&&result.provided===true)||!Array.isArray(ids)||!ids.length||ids.length>25||new Set(ids).size!==ids.length)throw new OpenAIRequestError('Complete real Go-To-Market before preparing marketing.','validation');
  const candidates=ids.map(id=>result.ideas.find(idea=>idea.id===id));
  if(candidates.some(idea=>!idea?.gtm||!idea?.plan))throw new OpenAIRequestError('A selected GTM strategy is missing.','validation');
  return candidates;
}
export const marketingWorkTotal=(count,agents)=>count+agents*Math.ceil(count/5);
