import {Worker} from 'node:worker_threads';
export const MAX_UPLOAD_BYTES=8*1024*1024;
export function readStartingDocument(bytes,filename,{timeoutMs=20000}={}){
 const extension=String(filename).split('.').at(-1).toLowerCase();
 if(!['pdf','docx','txt','md','json'].includes(extension))throw new Error('Upload a PDF, DOCX, TXT, Markdown or JSON document.');
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_UPLOAD_BYTES)throw new Error('Upload a non-empty document up to 8 MB.');
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./document-reader-worker.mjs',import.meta.url),{execArgv:[],workerData:{bytes,extension},resourceLimits:{maxOldGenerationSizeMb:256}});
  let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);void worker.terminate();error?reject(error):resolve(value);};
  const timer=setTimeout(()=>finish(new Error('Document reading timed out. Export a simpler text-based document and retry.')),timeoutMs);
  worker.once('message',message=>message.error?finish(new Error(message.error)):finish(null,message));
  worker.once('error',()=>finish(new Error('This document could not be read. Export a text-based PDF, DOCX or TXT file.')));
  worker.once('exit',()=>{if(!settled)finish(new Error('The document reader stopped. Try a simpler document.'));});
 });
}
