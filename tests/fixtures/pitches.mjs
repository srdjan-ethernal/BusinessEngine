import {randomUUID} from 'node:crypto';
import {PITCH_SECTIONS} from '../../server/project-pitches.mjs';
export const pitchData=kind=>({headline:'A measured robotics pilot for European manufacturers',sections:PITCH_SECTIONS[kind].map((title,index)=>({body:(index===0?'Help manufacturers discover whether a focused robotics inspection pilot can improve their workflow. ':'The proposed offer requires customer discovery and pilot validation before revenue or impact claims can be made. ')+title+'. No verified customers, revenue or funding are available in this snapshot. '+(kind==='investor'?'Funding amount and commercial traction remain to be defined.':'Discuss a scoped discovery meeting and the next validation experiment.')}))});
export function pitchMock({calls=[],fail=false,wait}={}){return {ready:true,async request(options){
 calls.push(options);if(wait)await wait;
 const reservationId=await options.beforeRequest({estimatedInputTokens:1000,maxOutputTokens:6500}),callId=randomUUID();
 await options.onEvent({event:'request_started',callId,provider:'openai',payload:{input:options.input},reservationId});
 await options.onUsage({reservationId,inputTokens:1000,outputTokens:1000,totalTokens:2000});
 if(fail)throw Object.assign(new Error('Provider private account details'),{code:'quota'});
 const data=pitchData(options.kind.replace('pitch_',''));await options.onEvent({event:'response_received',callId,provider:'openai',payload:{data},httpStatus:200});return {data,model:'test-model'};
}};}
