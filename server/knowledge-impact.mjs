const fieldNames={problem:'Customer problem',customer:'Target customer',offer:'Offer',market:'Market',pricing:'Pricing assumptions',assumptions:'Key assumptions'};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// This identifies context differences, not output truth or permission to resend.
export function assessKnowledgeImpact(captured,current,reviews=[]){
 if(!captured?.id||!captured.data)return {status:'unknown',reasons:[{kind:'missing_context',message:'No complete captured thesis snapshot. Historical or supplied material was not retroactively linked.'}]};
 if(!current)return {status:'unknown',reasons:[{kind:'missing_current',message:'No current thesis is recorded.'}]};
 const reasons=[];
 for(const [field,label] of Object.entries(fieldNames))if(!same(captured.data?.[field],current.data?.[field]))reasons.push({kind:'thesis_field',field,label,before:captured.data?.[field]??null,after:current.data?.[field]??null,message:label+' changed after this context was captured.'});
 const original=captured.claims||[],latest=current.claims||[];
 for(const claim of original){const replacement=latest.find(c=>c.id===claim.id);if(!replacement||replacement.version!==claim.version)reasons.push({kind:'claim_version',claimId:claim.id,fromVersion:claim.version,toVersion:replacement?.version||null,message:replacement?'A captured claim has a newer version.':'A captured claim is not in the current thesis context.'});
  for(const link of claim.evidence||[]){const review=reviews.find(r=>r.evidenceId===link.id&&r.claimId===claim.id&&r.claimVersion===claim.version);if(review&&review.id!==link.source?.review?.id)reasons.push({kind:'evidence_review',claimId:claim.id,evidenceId:link.id,reviewId:review.id,message:'Evidence has a newer human assessment: '+review.status+'. This does not rewrite the saved output.'});}
 }
 for(const claim of latest)if(!original.some(c=>c.id===claim.id))reasons.push({kind:'added_claim',claimId:claim.id,message:'A claim in the current context was not part of the captured context.'});
 return {status:reasons.length?'needs_review':'matches_context',reasons:reasons.length?reasons:[{kind:'unchanged',message:'The recorded thesis fields, selected claim versions and linked human assessments match. This is not independent verification.'}]};
}

export async function savedSourceCatalogue(db,owner,business){
 const all=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results||[],items=[],seen=new Set();
 function addSources(value,origin,key,artifactId){
  const sources=value?.sources||[],findings=value?.findings||[];
  for(const [index,s] of sources.entries()){
   if(typeof s.url!=='string')continue;let url;try{url=new URL(s.url);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)continue;}catch{continue;}
   const id=key+':'+index;if(seen.has(id)||items.length>=500)continue;seen.add(id);
   const matching=findings.filter(f=>(f.sourceIds||[]).includes(s.id)||(f.sourceUrls||[]).includes(s.url));
   items.push({id,sourceId:String(s.id||''),title:String(s.title||url.hostname).slice(0,200),url:url.href,origin,artifactId,retrievedAt:s.retrievedAt||null,excerpt:matching.map(f=>f.claim||f.text||'').join('\n').slice(0,4000),excerptKind:'Saved model finding or source description; not a verbatim source quotation.',sourceType:'unknown',publicationYear:null,region:'',unit:''});
  }
 }
 for(const row of await all("SELECT d.run_id,d.idea_id,d.provider,json_extract(d.document_json,'$.sources') AS sources_json FROM plan_dossiers d WHERE d.owner_id=? AND d.business_id=? ORDER BY d.run_id,d.idea_id",owner,business)){const d={sources:JSON.parse(row.sources_json||'[]')};addSources(d,'Business analysis PDF · '+row.provider,'pdf:'+row.run_id+':'+row.idea_id,'plan-pdf:'+row.run_id+':'+row.idea_id);}
 for(const row of await all('SELECT o.stage,o.provider,o.generated_at,o.ideas_json,m.metadata_json FROM stage_outputs o LEFT JOIN stage_metadata m ON m.owner_id=o.owner_id AND m.business_id=o.business_id AND m.stage=o.stage WHERE o.owner_id=? AND o.business_id=? ORDER BY o.stage',owner,business)){
  const key='stage:'+row.stage+':'+row.generated_at,meta=JSON.parse(row.metadata_json||'{}');addSources(meta.research,'Saved stage research · '+row.provider,key,key);
  for(const idea of JSON.parse(row.ideas_json)){if(idea.gtm?.research)addSources(idea.gtm.research,'Candidate '+idea.id+' GTM · '+row.provider,key+':idea:'+idea.id,key);}
 }
 for(const row of await all("SELECT c.run_id,c.task_key,c.value_json,json_extract(r.config_json,'$.provider') AS provider FROM pmf_checkpoints c JOIN pmf_runs r ON r.id=c.run_id WHERE r.owner_id=? AND r.business_id=? AND (c.task_key GLOB 'research:[0-9]*' OR c.task_key GLOB 'plan-research:[0-9]*' OR c.task_key GLOB 'gtm:research:[0-9]*') ORDER BY c.run_id,c.task_key",owner,business)){
  if(!/^(?:research|plan-research|gtm:research):\d+$/.test(row.task_key))continue;const checkpoint=JSON.parse(row.value_json);if(checkpoint.version!==1)continue;
  addSources({sources:checkpoint.sources||checkpoint.data?.sources,findings:checkpoint.data?.findings},'Accepted research checkpoint · '+(row.provider||'unknown provider'),row.run_id+':'+row.task_key,'run:'+row.run_id);
 }
 return {items,truncated:items.length===500,notice:'Saved citations, not newly verified sources. At most 500 references, in deterministic document/stage/checkpoint order. Publication year, region and metric unit stay unknown unless recorded. Import a reference to assess its relationship to a claim.'};
}
