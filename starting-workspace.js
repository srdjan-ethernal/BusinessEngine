(function(){
 'use strict';
 const pending=new Map(),labels={2:'2 — PMF (Product Market Fit)',3:'3 — GTM (Go-To-Market)',4:'4 — Marketing',5:'5 — Sales'};
 const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const files=id=>{if(!pending.has(id))pending.set(id,{});return pending.get(id);};
 function fields(business,enabled){const p=business.params||{},step=p.startStep??2,f=files(business.id);
  return '<label class="field"><span class="field-title">Start from Step<span class="required">*</span></span><select name="startStep" id="start-from-step">'+Object.entries(labels).map(([value,label])=>'<option value="'+value+'" '+(Number(value)===step?'selected ':'')+(Number(value)>2&&!enabled?'disabled':'')+'>'+label+'</option>').join('')+'</select></label><p class="hint">Start with PMF, or supply your existing work and continue with one business. Earlier stages will be labelled Provided, without generated scores.'+(!enabled?' Document uploads require the Node/Hetzner server workspace.':'')+'</p>'+[['business-plan','Business plan','businessPlanId'],['gtm','GTM strategy','gtmDocumentId']].map(([kind,label,key])=>'<label class="field starting-document" data-input-kind="'+kind+'"><span class="field-title">'+label+'<span class="required">*</span></span><input type="file" name="starting-'+kind+'" accept=".pdf,.docx,.txt,.md,.json"><small data-document-status="'+kind+'">'+e(f[kind]?.file?.name||(p[key]?'Saved document attached':'Upload PDF, DOCX, TXT, Markdown or JSON · up to 8 MB'))+'</small></label>').join('')+'<p class="hint" id="starting-input-help">Uploads are stored privately with this project. Their extracted text is used by the selected stage. Scanned PDFs need OCR first.</p>';
 }
 function bind(form,business){
  const selected=form.elements.startStep;if(!selected)return;
  const f=files(business.id),params=business.params;
  function update(){const step=Number(selected.value);for(const [kind,key,minimum] of [['business-plan','businessPlanId',3],['gtm','gtmDocumentId',4]]){const label=form.querySelector('[data-input-kind="'+kind+'"]'),input=form.elements['starting-'+kind];label.hidden=step<minimum;input.required=step>=minimum&&!params[key]&&!f[kind]?.file&&!f[kind]?.id;}
   form.querySelector('#starting-input-help').hidden=step<3;form.elements.website.required=step===5;form.elements.website.placeholder=step===5?'https://your-existing-business.com':'';const count=form.elements.planCount;if(step>2){if(!count.readOnly)count.dataset.originalCount=count.value;count.value='1';count.readOnly=true;}else if(count.readOnly){count.value=count.dataset.originalCount||String(params.planCount||100);count.readOnly=false;}}
  selected.onchange=update;
  for(const kind of ['business-plan','gtm'])form.elements['starting-'+kind].onchange=event=>{const file=event.currentTarget.files[0];if(file)f[kind]={file};else delete f[kind];form.querySelector('[data-document-status="'+kind+'"]').textContent=file?.name||'Choose a document';update();};
  update();
 }
 function read(form,business,enabled){
  const step=Number(form.elements.startStep?.value||2),p=business.params||{},f=files(business.id);
  if(![2,3,4,5].includes(step))throw new Error('Choose a starting step from 2 to 5.');
  if(step>2&&!enabled)throw new Error('Document uploads require the Node/Hetzner server workspace.');
  for(const [kind,key,minimum] of [['business-plan','businessPlanId',3],['gtm','gtmDocumentId',4]])if(step>=minimum){
   if(!f[kind]?.file&&!f[kind]?.id&&!p[key])throw new Error('Upload the '+(kind==='gtm'?'GTM strategy':'business plan')+' before continuing.');
   const file=f[kind]?.file;if(file&&(file.size>8*1024*1024||!file.size||! /\.(?:pdf|docx|txt|md|json)$/i.test(file.name)))throw new Error('Choose a PDF, DOCX, TXT, Markdown or JSON file up to 8 MB.');
  }
  return {startStep:step,businessPlanId:step>=3?f['business-plan']?.id||p.businessPlanId||'':'',gtmDocumentId:step>=4?f.gtm?.id||p.gtmDocumentId||'':''};
 }
 async function save(record,start,server){
  const f=files(record.id),step=record.params.startStep||2;
  try{
   let saved=(await server.save({...record,created:record.revision===undefined?false:record.created,activeStep:0})).business;
   for(const [kind,key,minimum] of [['business-plan','businessPlanId',3],['gtm','gtmDocumentId',4]])if(step>=minimum&&f[kind]?.file&&!f[kind].id){const uploaded=await server.uploadStartingDocument(record.id,kind,f[kind].file,saved.revision);f[kind].id=uploaded.document.id;saved.revision=uploaded.revision;record.params[key]=uploaded.document.id;}
   for(const [kind,key,minimum] of [['business-plan','businessPlanId',3],['gtm','gtmDocumentId',4]])if(step>=minimum&&f[kind]?.id)record.params[key]=f[kind].id;
   saved=(await server.save({...saved,params:record.params,created:start||record.created,activeStep:start?step-1:0})).business;
   if(start&&step>2){await server.activateStartingPoint(record.id,saved.revision);saved=(await server.workspace()).businesses.find(b=>b.id===record.id);if(!saved)throw new Error('The saved project could not be reopened.');}
   pending.delete(record.id);return {business:saved};
  }catch(error){try{error.latestBusiness=(await server.workspace()).businesses.find(b=>b.id===record.id);}catch{}throw error;}
 }
 function providedView(business,stage){
  const result=business.results[stage],idea=result.ideas[0],docs=result.documents||[],content=doc=>doc.kind==='gtm'?idea.gtm?.sourceDocument?.text:idea.plan?.sourceDocument?.text;
  return '<section class="panel phase-card"><h2>Provided input</h2><p>This stage uses your uploaded work. No BusinessEngine research or agent scores were generated for this earlier stage.</p>'+docs.map(doc=>'<details class="marketing-post"><summary>'+e(doc.kind==='gtm'?'GTM strategy':'Business plan')+' · '+e(doc.filename)+'</summary><p><a href="/api/businesses/'+encodeURIComponent(business.id)+'/starting-documents/'+encodeURIComponent(doc.id)+'/download" download>Download original document</a></p><pre class="starting-document-text">'+e(content(doc))+'</pre></details>').join('')+(result.sourceWebsite?'<p><strong>Starting website:</strong> <a href="'+e(result.sourceWebsite)+'" target="_blank" rel="noopener noreferrer">'+e(result.sourceWebsite)+'</a></p>':'')+'<div class="phase-actions"><button class="button secondary" data-step="0">Project parameters</button><button class="button primary" data-next="'+(business.params.startStep-1)+'">Continue to '+e(labels[business.params.startStep].split(' — ')[1])+'</button></div></section>';
 }
 window.BusinessStarting={fields,bind,read,save,providedView,hasPending:id=>Object.values(files(id)).some(value=>value.file&&!value.id)};
})();
