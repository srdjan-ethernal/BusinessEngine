const MAX_ARTIFACT_BYTES=1900000;
const ideaId=value=>Number.isInteger(value)&&value>=1&&value<=100;
const fail=message=>{throw new Error(message);};

// Artifacts are persisted before the stage is published. Only the worker that
// still owns the active lease may write; read routes additionally require the
// completed stage's explicit dossierRunId publication marker.
export function createDossierStore({db,now=Date.now}={}){
  if(!db?.prepare)throw new Error('A database is required for business reports.');
  const statement=(sql,...values)=>db.prepare(sql).bind(...values);
  const current=`stage=1 AND id=? AND owner_id=? AND business_id=? AND lease_token=? AND lease_expires>? AND status='running' AND EXISTS(SELECT 1 FROM jobs j WHERE j.owner_id=pmf_runs.owner_id AND j.business_id=pmf_runs.business_id AND j.stage=1 AND j.status='running' AND j.token=pmf_runs.job_token)`;
  const aborted=()=>new DOMException('The business report run no longer owns its worker lease.','AbortError');
  return {
    async load({runId,ownerId,businessId,ideaId:id}){
      if(!ideaId(id))throw new Error('Invalid report idea ID.');
      const row=await statement('SELECT document_json,page_count,generated_at,provider,model FROM plan_dossiers WHERE run_id=? AND owner_id=? AND business_id=? AND idea_id=?',runId,ownerId,businessId,id).first();
      return row?{...JSON.parse(row.document_json),pageCount:row.page_count}:null;
    },
    async save({runId,ownerId,businessId,leaseToken,dossier,pdf,pageCount=dossier?.pageCount}){
      if(!dossier||!ideaId(dossier.ideaId)||dossier.version!==1||typeof dossier.title!=='string'||!dossier.title.trim()||!Number.isInteger(pageCount)||pageCount<1)fail('A generated business report with a positive page count is required.');
      if(!['openai','gemini','munito'].includes(dossier.provider)||typeof dossier.model!=='string'||!dossier.model||!Number.isFinite(Date.parse(dossier.generatedAt)))fail('Business report provenance is required.');
      if(!(pdf instanceof Uint8Array)||pdf.byteLength<100||new TextDecoder().decode(pdf.subarray(0,5))!=='%PDF-')fail('A generated PDF document is required.');
      const document={...dossier,pageCount},encoded=JSON.stringify(document),jsonSize=new TextEncoder().encode(encoded).byteLength;
      if(jsonSize+pdf.byteLength>MAX_ARTIFACT_BYTES)fail('The business report exceeds its durable storage limit.');
      const guardValues=[runId,ownerId,businessId,leaseToken,now()];
      const result=await statement(`INSERT INTO plan_dossiers(run_id,owner_id,business_id,idea_id,document_json,pdf_bytes,page_count,generated_at,provider,model) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM pmf_runs WHERE ${current}) ON CONFLICT(run_id,idea_id) DO UPDATE SET document_json=excluded.document_json,pdf_bytes=excluded.pdf_bytes,page_count=excluded.page_count,generated_at=excluded.generated_at,provider=excluded.provider,model=excluded.model`,runId,ownerId,businessId,dossier.ideaId,encoded,pdf,pageCount,dossier.generatedAt,dossier.provider,dossier.model,...guardValues).run();
      if(!result.meta?.changes)throw aborted();
      return {ideaId:dossier.ideaId,pageCount,generatedAt:dossier.generatedAt,provider:dossier.provider,model:dossier.model};
    }
  };
}
