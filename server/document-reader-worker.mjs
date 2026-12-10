import {parentPort,workerData} from 'node:worker_threads';
globalThis.fetch=async()=>{throw new Error('Remote resources are disabled while reading documents.');};
const bytes=new Uint8Array(workerData.bytes),extension=workerData.extension;
try{
 let text,pages=null;
 if(extension==='pdf'){
  if(Buffer.from(bytes.subarray(0,5)).toString()!=='%PDF-')throw new Error('The file is not a PDF document.');
  const {getDocumentProxy,extractText}=await import('unpdf');
  const pdf=await getDocumentProxy(bytes,{isEvalSupported:false,useWorkerFetch:false,useSystemFonts:false,disableFontFace:true,disableAutoFetch:true,cMapUrl:undefined,standardFontDataUrl:undefined});
  try{if(pdf.numPages>250)throw new Error('Upload a PDF with at most 250 pages.');const result=await extractText(pdf,{mergePages:true});text=result.text;pages=result.totalPages;}finally{await pdf.loadingTask.destroy();}
 }else if(extension==='docx'){
  const buffer=Buffer.from(bytes);let end=-1;
  for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--)if(buffer.readUInt32LE(i)===0x06054b50){end=i;break;}
  if(end<0)throw new Error('The file is not a DOCX document.');
  const count=buffer.readUInt16LE(end+10);let position=buffer.readUInt32LE(end+16),total=0;
  if(count>2000)throw new Error('This DOCX contains too many embedded files.');
  for(let i=0;i<count;i++){
   if(position+46>buffer.length||buffer.readUInt32LE(position)!==0x02014b50)throw new Error('The DOCX archive is invalid.');
   total+=buffer.readUInt32LE(position+24);if(total>32*1024*1024||buffer.readUInt16LE(position+8)&1)throw new Error('Upload an unencrypted DOCX with fewer embedded files.');
   position+=46+buffer.readUInt16LE(position+28)+buffer.readUInt16LE(position+30)+buffer.readUInt16LE(position+32);
  }
  const mammoth=await import('mammoth');text=(await mammoth.extractRawText({buffer},{externalFileAccess:false})).value;
 }else{
  text=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8',{fatal:true}).decode(bytes);
  if(extension==='json')JSON.parse(text);
 }
 text=String(text||'').replace(/\u0000/g,'').trim();
 if(!text)throw new Error('The document has no readable text. For scanned PDFs, run OCR first or upload TXT/DOCX.');
 if(text.length>200000)throw new Error('The extracted document is too large. Upload a version containing only the business plan or GTM content.');
 parentPort.postMessage({text,pages});
}catch(error){
 const known=/^(?:Upload |The (?:file|document|DOCX)|This DOCX)/.test(error.message||'');
 parentPort.postMessage({error:known?error.message:'The document could not be read. Use an unencrypted text-based PDF, DOCX, TXT, Markdown or JSON file.'});
}
