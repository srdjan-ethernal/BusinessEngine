import {randomUUID,createHash} from 'node:crypto';
import {readStartingDocument,MAX_UPLOAD_BYTES} from './document-reader.mjs';
import {existingWebsite} from './porkbun-client.mjs';

export function createStartingInputs({db,now=Date.now,readDocument=readStartingDocument}={}){
 const st=(sql,...values)=>db.prepare(sql).bind(...values),one=(sql,...values)=>st(sql,...values).first(),all=async(sql,...values)=>(await st(sql,...values).all()).results||[];
 const fail=(message,status=422)=>{throw Object.assign(new Error(message),{status});};
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const metadata=row=>({id:row.id,kind:row.kind,filename:row.filename,bytes:row.bytes?.byteLength??row.byte_count,sha256:row.sha256,pages:row.page_count,createdAt:row.created_at});
 const guard='EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND mutation_token=?)';let readers=0;
 async function document(owner,business,id,kind){const row=await one('SELECT * FROM starting_documents WHERE owner_id=? AND business_id=? AND id=?',owner,business,id||'');if(!row||kind&&row.kind!==kind)fail('Upload the required '+(kind==='gtm'?'GTM strategy':'business plan')+' for this project.',kind?422:404);return row;}
 function source(row){return {id:row.kind==='gtm'?'U_GTM':'U_PLAN',title:row.filename,kind:'uploaded',documentId:row.id};}
 async function activate(request,owner,business,row){
  let body;try{body=await request.json();}catch{fail('Enter valid starting-point settings.',400);}
  if(body.expectedRevision!==row.revision)fail('This project changed. Refresh before continuing.',409);
  const record=JSON.parse(row.record_json),p=record.params,step=p.startStep??2;
  if(!Number.isInteger(step)||step<2||step>5)fail('Choose a starting step from 2 to 5.');
  if(step===2)return json({revision:row.revision,activeStep:1});
  const plan=await document(owner,business,p.businessPlanId,'business-plan'),gtm=step>=4?await document(owner,business,p.gtmDocumentId,'gtm'):null;
  let website=null;
  if(step===5){try{website=existingWebsite(p.website);}catch{fail('Enter the public HTTPS website or domain to use for Sales.');}}
  const signature=JSON.stringify([step,plan.id,gtm?.id||'',website||'']);
  const old=await one('SELECT metadata_json FROM stage_metadata WHERE owner_id=? AND business_id=? AND stage=1',owner,business);
  if(JSON.parse(old?.metadata_json||'{}').entrySignature===signature)return json({revision:row.revision,activeStep:step-1});
  if(await one("SELECT stage FROM jobs WHERE owner_id=? AND business_id=? AND status!='idle'",owner,business))fail('Save the changed project parameters before replacing its starting inputs.',409);
  const mutation=randomUUID(),timestamp=now();record.activeStep=step-1;record.created=true;record.meta={...record.meta,nextAction:'Continue with '+({3:'Go-To-Market',4:'Marketing',5:'Sales'})[step]+'.'};
  const planData={id:1,name:p.name,executiveSummary:plan.text_content.slice(0,1200),sourceDocument:{...metadata(plan),text:plan.text_content},sourceIds:['U_PLAN']};
  const idea={id:1,name:p.name,provided:true,plan:planData};
  if(gtm)idea.gtm={imported:true,sourceIds:['U_PLAN','U_GTM'],sourceDocument:{...metadata(gtm),text:gtm.text_content},catalogue:[],research:{sources:[source(plan),source(gtm)],findings:[],gaps:['Uploaded documents are supplied inputs; no independent PMF or GTM validation was performed.'],queries:[]}};
  if(website)idea.sourceWebsite=website;
  const queries=[st('UPDATE businesses SET record_json=?,revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=?',JSON.stringify(record),mutation,timestamp,owner,business,row.revision)];
  for(let stage=1;stage<step-1;stage++){
   const docs=stage===1?[metadata(plan)]:[metadata(plan),metadata(gtm)];
   queries.push(st(`UPDATE jobs SET status='complete',elapsed_ms=duration_ms,last_error=NULL,token=?,updated_at=? WHERE owner_id=? AND business_id=? AND stage=? AND ${guard}`,randomUUID(),timestamp,owner,business,stage,owner,business,mutation));
   queries.push(st(`INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) SELECT ?,?,?,'uploaded',?,?,? WHERE ${guard}`,owner,business,stage,new Date(timestamp).toISOString(),JSON.stringify([idea]),'[1]',owner,business,mutation));
   queries.push(st(`INSERT INTO stage_metadata(owner_id,business_id,stage,metadata_json) SELECT ?,?,?,? WHERE ${guard}`,owner,business,stage,JSON.stringify({provided:true,entrySignature:signature,startingPoint:step,documents:docs,...(stage===3?{sourceWebsite:website}:{})}),owner,business,mutation));
  }
  const result=await db.batch(queries);if(!result[0].meta?.changes)fail('This project changed. Refresh before continuing.',409);
  return json({revision:row.revision+1,activeStep:step-1});
 }
 async function handle(request,owner,business,suffix){
  if(!/^starting-(?:documents|point)(?:\/|$)/.test(suffix))return null;
  try{
   const row=await one('SELECT * FROM businesses WHERE owner_id=? AND id=?',owner,business);if(!row)fail('Business not found.',404);
   const url=new URL(request.url),method=request.method;
   if(method!=='GET'&&(request.headers.get('origin')&&request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site'))fail('Use this application to upload project inputs.',403);
   if(suffix==='starting-point'&&method==='POST')return await activate(request,owner,business,row);
   if(suffix==='starting-documents'&&method==='GET')return json({documents:(await all('SELECT id,kind,filename,length(bytes) AS byte_count,sha256,page_count,created_at FROM starting_documents WHERE owner_id=? AND business_id=? ORDER BY created_at DESC',owner,business)).map(metadata)});
   if(suffix==='starting-documents'&&method==='POST'){
    const expected=Number(url.searchParams.get('revision')),kind=url.searchParams.get('kind'),filename=(url.searchParams.get('filename')||'').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180);
    if(expected!==row.revision)fail('This project changed. Refresh before uploading.',409);
    if(!['business-plan','gtm'].includes(kind)||!filename)fail('Choose the document type and filename.',400);
    if(readers>=2)fail('Other documents are being read. Retry this upload shortly.',429);
    const chunks=[];let length=0;const reader=request.body?.getReader();if(!reader)fail('Choose a document.');
    try{while(true){const item=await reader.read();if(item.done)break;length+=item.value.byteLength;if(length>MAX_UPLOAD_BYTES){await reader.cancel();fail('Upload a document up to 8 MB.',413);}chunks.push(item.value);}}finally{reader.releaseLock();}
    const bytes=Buffer.concat(chunks),id=randomUUID(),mutation=randomUUID();let parsed;
    readers++;try{parsed=await readDocument(bytes,filename);}catch(error){fail(error.message);}finally{readers--;}
    const timestamp=now(),hash=createHash('sha256').update(bytes).digest('hex'),extension=filename.split('.').at(-1).toLowerCase();
    const type=extension==='pdf'?'application/pdf':extension==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'text/plain; charset=utf-8';
    const result=await db.batch([
     st('UPDATE businesses SET revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=? AND (SELECT COUNT(*) FROM starting_documents WHERE owner_id=? AND business_id=?)<20',mutation,timestamp,owner,business,expected,owner,business),
     st(`INSERT INTO starting_documents(id,owner_id,business_id,kind,filename,media_type,bytes,text_content,sha256,page_count,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,id,owner,business,kind,filename,type,bytes,parsed.text,hash,parsed.pages,timestamp,owner,business,mutation)
    ]);
    if(!result[0].meta?.changes)fail('The project changed or already has 20 uploaded files. Refresh before continuing.',409);
    return json({document:{id,kind,filename,bytes:length,sha256:hash,pages:parsed.pages,createdAt:timestamp},revision:expected+1},201);
   }
   const match=suffix.match(/^starting-documents\/([a-zA-Z0-9-]+)(\/download)?$/);
   if(method==='GET'&&match){
    const row=await document(owner,business,match[1]);
    if(!match[2])return json({document:{...metadata(row),text:row.text_content}});
    return new Response(row.bytes,{headers:{'Content-Type':row.media_type,'Content-Disposition':"attachment; filename=\"document\"; filename*=UTF-8''"+encodeURIComponent(row.filename),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Length':String(row.bytes.byteLength)}});
   }
   fail('Starting input action not found.',404);
  }catch(error){return json({error:error.status?error.message:'The document could not be processed. Use a readable PDF, DOCX, TXT or Markdown file.'},error.status||422);}
 }
 return {handle};
}
