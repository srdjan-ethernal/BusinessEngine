import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {renderDossierPdf,validateDossierSectionLayout,validateDossierCoverLayout} from '../server/dossier-pdf.mjs';

const titles=['Executive summary and investment decision','Customer problem and unmet demand','Target customers and buying process','Total addressable market (TAM)','Serviceable available market (SAM)','Serviceable obtainable market (SOM)','Competitors and alternatives','Positioning and differentiation','Product and service design','Technology and delivery feasibility','Business model and pricing','Acquisition and go-to-market','Sales process and partnerships','Implementation roadmap','Work packages and responsibilities','Startup budget and funding','Operating costs and unit economics','Cash flow and financial scenarios','Risk register and mitigations','Regulation and compliance','Validation experiments and decision gates','Evidence, assumptions and next steps'];

export function sampleDossier(){
  const evidence='The proposed pilot serves manufacturers with a repeatable packaging workflow. Published industrial output is useful context, but it does not prove willingness to pay for this particular offer. Customer interviews must establish the task frequency, current process cost, acceptable downtime and the budget owner before the team commits to an installation.';
  const design='A practical test starts with one measured workflow and a documented baseline. The founder owns the commercial decision, a delivery lead owns the trial setup, and the customer approves the acceptance criteria. The team should record the quality rate, operator time, maintenance effort and safety review results using the same definitions before and after the pilot.';
  const economics='Financial values are planning assumptions rather than verified demand. Estimate the reachable customer count, annual purchase frequency and net price separately. Apply an explicit conversion funnel and delivery capacity ceiling when translating the reachable market into obtainable revenue. A downside case should reduce conversion and raise installation effort together, because these risks can occur in the same customer account.';
  const action='The next decision requires attributable evidence. Interview purchasing and operational stakeholders independently, compare the proposed service with in-house work and existing suppliers, and obtain written quotes for the largest cost items. A positive signal should include a paid trial or a documented purchasing step. Interest without a budget, deadline and responsible buyer should remain an unresolved hypothesis.';
  const discipline='Review the pilot at a scheduled decision gate rather than extending it automatically. Continue only if the measured benefit exceeds the agreed operating threshold and the remaining delivery cost fits the available capital. Assign each unresolved issue an owner, a completion date and a clear consequence. Preserve contrary evidence in the report so the investment decision can be revised when assumptions fail.';
  const measurement='Maintain a dated assumptions register alongside the source material. Record who supplied each estimate, which market and period it covers, and whether the information is independently verified. Reconcile the largest uncertainties with the available implementation capacity before translating an illustrative opportunity into a funding request.';
  return {version:1,ideaId:7,title:'Čačak precision robotics - a measured pilot business',generatedAt:'2026-12-08T12:00:00Z',provider:'fixture',model:'Illustrative report - no live AI request',brief:{name:'Robot factory',industry:'Robotics and automation',region:'Europe'},sources:[{id:'S001',url:'https://ec.europa.eu/eurostat/',title:'Eurostat public statistics'},{id:'S002',url:'https://www.oecd.org/industry/',title:'OECD industry research'}],sections:titles.map((title,index)=>({id:'chapter-'+(index+1),title,body:'This chapter examines '+title.toLowerCase()+' for the proposed Čačak service. '+[evidence,design,economics,action,discipline,measurement].join('\n\n'),sourceIds:['S001','S002'],table:index===15?{columns:['Cost category','Planning amount','Validation action'],rows:[['Pilot equipment','EUR 25,000','Obtain two supplier quotes'],['Initial delivery','EUR 12,000','Validate a measured installation'],['Contingency','EUR 8,000','Release only after decision gate']]}:{columns:[],rows:[]}}))};
}

function streams(bytes){
  const text=bytes.toString('latin1'),output=[];let position=0;
  while((position=text.indexOf('stream\n',position))>=0){
    const dictionary=text.slice(text.lastIndexOf('<<',position),position),length=Number(dictionary.match(/\/Length (\d+)/)?.[1]);
    if(!Number.isInteger(length))break;
    const start=position+7,buffer=bytes.subarray(start,start+length);output.push(inflateSync(buffer));position=start+length+10;
  }
  return output;
}

function pageText(bytes){
  return streams(bytes).map(buffer=>buffer.toString('ascii')).filter(text=>text.includes(' Tj ET')).map(text=>[...text.matchAll(/<([0-9A-F]+)> Tj ET/g)].map(match=>match[1].match(/.{4}/g).map(char=>String.fromCharCode(parseInt(char,16))).join('')).join('\n'));
}

test('detailed PDFs contain24 A4pages, real text, Unicode font mapping and accurate cross-reference offsets',()=>{
  const result=renderDossierPdf(sampleDossier()),bytes=result.bytes,source=bytes.toString('latin1');
  assert.equal(result.pageCount,24);assert.match(source,/^%PDF-1\.7/);assert.match(source,/\/Count 24\b/);assert.equal((source.match(/\/Type \/Page\b/g)||[]).length,24);assert.equal((source.match(/\/MediaBox \[0 0 595\.276 841\.89\]/g)||[]).length,24);
  assert.match(source,/\/FontFile2 \d+ 0 R/);assert.match(source,/\/ToUnicode \d+ 0 R/);assert.match(source,/\/Encoding \/Identity-H/);
  const text=pageText(bytes);assert.equal(text.length,24);assert.ok(text[0].includes('Čačak'));assert.ok(text[1].includes('Serviceable obtainable market (SOM)'));assert.ok(text[23].includes('Evidence, assumptions and next steps'));assert.ok(text.every((value,index)=>value.includes(String(index+1).padStart(2,'0')+' / 24')));assert.match(result.fileName,/^business-plan-007-cacak-.*\.pdf$/);
  const xref=Number(source.match(/startxref\n(\d+)\n%%EOF/)?.[1]);assert.equal(source.slice(xref,xref+5),'xref\n');
  const rows=source.slice(xref).match(/\d{10} 00000 n /g);assert.ok(rows.length>70);rows.forEach((row,index)=>assert.equal(source.slice(Number(row.slice(0,10)),Number(row.slice(0,10))+String(index+1).length+6),(index+1)+' 0 obj'));
});

test('each report section retains clickable safe evidence links and contents navigation without executable actions',()=>{
  const source=renderDossierPdf(sampleDossier()).bytes.toString('latin1');assert.equal((source.match(/\/S \/URI/g)||[]).length,44);assert.equal((source.match(/\/Dest \[/g)||[]).length,22);assert.match(source,/https:\/\/ec\.europa\.eu\/eurostat\//);assert.doesNotMatch(source,/\/JavaScript|\/Launch|\/OpenAction|\/EmbeddedFile/);
  for(const url of ['javascript:alert(1)','file:///private/report','http://127.0.0.1/admin','https://user:password@example.org/private']){const dossier=sampleDossier();dossier.sources[0].url=url;assert.throws(()=>renderDossierPdf(dossier),/invalid public source/);}
  const dossier=sampleDossier();dossier.sections[0].sourceIds=['S999'];assert.throws(()=>renderDossierPdf(dossier),/unavailable sources/);
  const planSpecific=sampleDossier();planSpecific.sources[0].id='P007S01';for(const section of planSpecific.sections)section.sourceIds=['P007S01','S002'];assert.ok(pageText(renderDossierPdf(planSpecific).bytes)[2].includes('P007S01'));
});

test('short and repeated prose are retained, long content flows, and unreadable or missing content stays invalid',()=>{
  let dossier=sampleDossier();dossier.sections.pop();assert.throws(()=>renderDossierPdf(dossier),/22 analysis sections/);
  dossier=sampleDossier();dossier.sections[0].body='Brief summary only.';assert.ok(pageText(renderDossierPdf(dossier).bytes)[2].includes('Brief summary only.'));
  dossier=sampleDossier();dossier.sections[1].body=dossier.sections[0].body;assert.equal(renderDossierPdf(dossier).pageCount,24);
  dossier=sampleDossier();dossier.sections[0].body=Array(320).fill('Longunbreakablewordswouldfillthepagewithsubstantiallymoretext').join(' ');assert.ok(renderDossierPdf(dossier).pageCount>24);
  dossier=sampleDossier();dossier.title='Unsupported \u{1F916}';assert.throws(()=>renderDossierPdf(dossier),/unsupported font character U\+1F916/);
  dossier=sampleDossier();dossier.sections[0].table={columns:['One','Two'],rows:[['mismatched']]};assert.ok(pageText(renderDossierPdf(dossier).bytes)[2].includes('mismatched'));
});

test('maximum bounded table and source registry remain readable and within page bounds',()=>{
  const dossier=sampleDossier();dossier.sources=Array.from({length:160},(_,index)=>({id:'S'+String(index+1).padStart(3,'0'),url:'https://example.org/evidence/'+(index+1),title:'Source '+(index+1)}));dossier.sections[15].sourceIds=dossier.sources.slice(0,12).map(source=>source.id);
  dossier.sections[15].body=dossier.sections[15].body.split(/\s+/).slice(0,305).join(' ');dossier.sections[15].table.rows.push(['Working capital','EUR 15,000','Confirm customer payment timing']);
  const result=renderDossierPdf(dossier);assert.equal(result.pageCount,24);assert.ok(result.bytes.length<300000,'Embedded Latin fonts should keep a 24-page report reasonably compact');
  const page=pageText(result.bytes)[17];assert.ok(page.includes('Cost category'));assert.ok(page.includes('EUR 25,000'));assert.ok(page.includes('S012'));
});

test('pre-checkpoint validation agrees with automatic pagination and retains source and font checks',()=>{
  const dossier=sampleDossier(),registry=new Map(dossier.sources.map(source=>[source.id,source]));
  for(const section of dossier.sections){const layout=validateDossierSectionLayout(section,{sources:registry});assert.equal(layout.pageCount,1);assert.ok(layout.fontSize>=10.5);assert.ok(layout.bodyEnd<=layout.contentEnd);}
  assert.equal(renderDossierPdf(dossier).pageCount,24);
  dossier.sections[0].body=Array(360).fill('extraordinary').join(' ');
  assert.ok(validateDossierSectionLayout(dossier.sections[0],{sources:dossier.sources}).pageCount>1);
  assert.ok(renderDossierPdf(dossier).pageCount>24);
  const glyph=sampleDossier();glyph.sections[0].table={columns:['Status','Owner'],rows:[['\u{1F916}','Founder']]};
  assert.throws(()=>validateDossierSectionLayout(glyph.sections[0],{sources:glyph.sources}),/unsupported font character/);
  const missing=sampleDossier();missing.sections[0].sourceIds=['P007S01'];assert.throws(()=>validateDossierSectionLayout(missing.sections[0],{sources:missing.sources}),/unavailable public sources/);
});

test('cover preflight validates saved metadata before paid work with the same final-renderer limits',()=>{
  const dossier=sampleDossier();assert.equal(validateDossierCoverLayout(dossier).pageCount,1);
  const unsupported={...dossier,brief:{...dossier.brief,industry:'\u{1F916}'}};assert.throws(()=>validateDossierCoverLayout(unsupported),/unsupported font character/);assert.throws(()=>renderDossierPdf(unsupported),/unsupported font character/);
  const overlong={...dossier,brief:{...dossier.brief,name:'Overlong metadata '.repeat(40)}};assert.throws(()=>validateDossierCoverLayout(overlong),/project metadata is too long/);assert.throws(()=>renderDossierPdf(overlong),/project metadata is too long/);
});

test('long chapters and large tables paginate without losing their final text, rows, links or accurate page totals',()=>{
 const dossier=sampleDossier();dossier.sections[0].body=Array.from({length:350},(_,i)=>'Expanded business paragraph '+i+' addresses a concrete pilot assumption and its evidence.').join('\n\n')+'\n\nFINAL_LONG_CHAPTER';
 dossier.sections[0].table={columns:['Decision','Detailed analysis','Owner','Next action'],rows:Array.from({length:45},(_,i)=>['ROW-'+i,('Validate market and implementation assumptions with measured evidence. ').repeat(15),'Founder','TAIL-ROW-'+i])};
 const rendered=renderDossierPdf(dossier),text=pageText(rendered.bytes),source=rendered.bytes.toString('latin1');assert.ok(rendered.pageCount>30);assert.equal(text.length,rendered.pageCount);assert.match(source,new RegExp('/Count '+rendered.pageCount+'\\b'));assert.ok(text.join('\n').includes('FINAL_LONG_CHAPTER'));assert.ok(text.join('\n').includes('TAIL-ROW-44'));assert.ok(text.at(-1).includes('Evidence, assumptions and next steps'));assert.ok(text.every((page,i)=>page.includes(String(i+1).padStart(2,'0')+' / '+rendered.pageCount)));assert.equal((source.match(/\/Dest \[/g)||[]).length,22);
});

test('saved website source IDs render as clickable PDF evidence and unknown IDs or unsafe URLs remain rejected',()=>{
 const dossier=sampleDossier();dossier.sources.push({id:'W001',url:'https://existing-business.example/services',title:'Existing business offer',kind:'project-website',originStage:0},{id:'W004',url:'https://existing-business.example/contact',title:'Existing contact page',kind:'project-website',originStage:0});dossier.sections[0].sourceIds.push('W001','W004');
 const result=renderDossierPdf(dossier);assert.equal(result.pageCount,24);assert.ok(pageText(result.bytes)[2].includes('W001'));assert.ok(pageText(result.bytes)[2].includes('W004'));assert.match(result.bytes.toString('latin1'),/https:\/\/existing-business.example\/services/);
 for(const id of ['W000','W005','W999','brief','concept']){const invalid=structuredClone(dossier);invalid.sources[2].id=id;assert.throws(()=>renderDossierPdf(invalid),error=>error.code==='dossier_pdf'&&error.reason==='pdf_source');}
 const invalid=structuredClone(dossier);invalid.sources[2].url='http://127.0.0.1/private';assert.throws(()=>renderDossierPdf(invalid),error=>error.reason==='pdf_source');
});
