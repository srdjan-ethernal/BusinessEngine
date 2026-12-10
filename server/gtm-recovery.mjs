// Recover complete saved responses as untrusted drafts. Domain/schema checks
// still run before any checkpoint or output can be accepted.
export function loggedGtmDraft(payload,{provider,model,createdAt,logId}={}){
 try{
  if(payload?.error)return null;
  let text,actualModel=model;
  if(provider==='gemini'){
   if(payload?.promptFeedback?.blockReason&&payload.promptFeedback.blockReason!=='BLOCK_REASON_UNSPECIFIED'||payload?.candidates?.length!==1||payload.candidates[0].finishReason!=='STOP')return null;
   text=(payload.candidates[0].content?.parts||[]).filter(part=>part.thought!==true&&typeof part.text==='string').map(part=>part.text).join('');actualModel=payload.modelVersion||model;
  }else if(provider==='munito'){
   if(payload?.choices?.length!==1||payload.choices[0].finish_reason!=='stop'||payload.choices[0].message?.refusal)return null;
   text=payload.choices[0].message?.content;actualModel=payload.model||model;
  }else if(provider==='openai'){
   if(payload?.status!=='completed'||!Array.isArray(payload.output)||payload.output.some(item=>(item.content||[]).some(part=>part.type==='refusal')))return null;
   text=payload.output.filter(item=>item.type==='message'&&item.role==='assistant').flatMap(item=>(item.content||[]).filter(part=>part.type==='output_text'&&typeof part.text==='string').map(part=>part.text)).join('');actualModel=payload.model||model;
  }else return null;
  if(typeof text!=='string'||!text.trim()||Buffer.byteLength(text)>250000||typeof actualModel!=='string'||!Number.isFinite(createdAt))return null;
  const data=JSON.parse(text);if(!data||typeof data!=='object'||Array.isArray(data))return null;
  return {version:1,provider,model:actualModel,generatedAt:new Date(createdAt).toISOString(),data,usage:{},recoveredResponse:{logId,provider,requestedModel:model}};
 }catch{return null;}
}
