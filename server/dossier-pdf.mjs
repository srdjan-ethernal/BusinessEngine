// Server-side, dependency-free A4 report renderer. Fonts are redistributed under
// the bundled Bitstream Vera license. Reports contain no scripts or remote assets.
import {readFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
import {normalizeDossierTable} from './dossier-spec.mjs';
import {safeSourceUrl} from './openai-client.mjs';

const WIDTH=595.276,HEIGHT=841.89,MARGIN=50,CONTENT=WIDTH-MARGIN*2;
const INK=[.13,.16,.23],MUTED=[.40,.44,.51],ACCENT=[.34,.29,.69],LINE=[.85,.87,.91];
const clean=value=>String(value??'').normalize('NFC').replace(/\r\n?/g,'\n').replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\t/g,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
const fmt=value=>Number(value.toFixed(3)).toString();
const hex16=value=>value.toString(16).padStart(4,'0').toUpperCase();
const utf16=value=>'FEFF'+Array.from(clean(value)).map(char=>{const point=char.codePointAt(0);return point<=0xffff?hex16(point):hex16(0xd800+((point-0x10000)>>10))+hex16(0xdc00+((point-0x10000)&1023));}).join('');
const pdfString=value=>'('+String(value).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').replace(/[\r\n]/g,' ')+')';
export class DossierPdfError extends Error {constructor(message,reason){super(message);this.name='DossierPdfError';this.code='dossier_pdf';if(reason)this.reason=reason;}}
const fail=(message,reason)=>{throw new DossierPdfError(message,reason);};

function font(filename,name){
  const bytes=readFileSync(new URL('./fonts/'+filename,import.meta.url)),tables={};
  for(let index=0;index<bytes.readUInt16BE(4);index++){
    const position=12+index*16;
    tables[bytes.toString('ascii',position,position+4)]=bytes.readUInt32BE(position+8);
  }
  const units=bytes.readUInt16BE(tables.head+18),metrics=bytes.readUInt16BE(tables.hhea+34);
  const cmap=tables.cmap;let mapping;
  for(let index=0;index<bytes.readUInt16BE(cmap+2);index++){
    const position=cmap+4+index*8,offset=cmap+bytes.readUInt32BE(position+4);
    if(bytes.readUInt16BE(offset)===4){mapping=offset;if(bytes.readUInt16BE(position)===3&&bytes.readUInt16BE(position+2)===1)break;}
  }
  if(!mapping)fail('The embedded report font has no supported Unicode mapping.');
  const count=bytes.readUInt16BE(mapping+6)/2,end=mapping+14,start=end+count*2+2,delta=start+count*2,ranges=delta+count*2;
  // Font tables never change. Share metric caches across documents while every
  // rendered PDF still owns its separate used-character set for embedding.
  const glyphCache=new Map(),widthCache=new Map();
  const lookupGlyph=point=>{
    for(let index=0;index<count;index++){
      if(point>bytes.readUInt16BE(end+index*2))continue;
      if(point<bytes.readUInt16BE(start+index*2))return 0;
      const shift=bytes.readInt16BE(delta+index*2),range=bytes.readUInt16BE(ranges+index*2);
      if(!range)return (point+shift)&0xffff;
      const address=ranges+index*2+range+2*(point-bytes.readUInt16BE(start+index*2));
      if(address+2>bytes.length)return 0;
      const id=bytes.readUInt16BE(address);return id?(id+shift)&0xffff:0;
    }
    return 0;
  };
  const glyph=point=>{if(!glyphCache.has(point))glyphCache.set(point,lookupGlyph(point));return glyphCache.get(point);};
  const width=point=>{if(!widthCache.has(point))widthCache.set(point,bytes.readUInt16BE(tables.hmtx+Math.min(glyph(point),metrics-1)*4)*1000/units);return widthCache.get(point);};
  const bbox=[0,2,4,6].map(offset=>Math.round(bytes.readInt16BE(tables.head+36+offset)*1000/units));
  return {bytes,name,glyph,width,bbox,ascent:Math.round(bytes.readInt16BE(tables.hhea+4)*1000/units),descent:Math.round(bytes.readInt16BE(tables.hhea+6)*1000/units),used:new Set([32])};
}

const cachedFonts={regular:font('Vera.ttf','BitstreamVeraSans'),bold:font('VeraBd.ttf','BitstreamVeraSansBold')};
function freshFonts(){return Object.fromEntries(Object.entries(cachedFonts).map(([key,value])=>[key,{...value,used:new Set([32])}]));}
function textWidth(text,size,face){let total=0;for(const char of text)total+=face.width(char.codePointAt(0))*size/1000;return total;}
function assertGlyphs(text,face){for(const char of text){const point=char.codePointAt(0);if(char==='\n')continue;if(point>0xffff||!face.glyph(point))fail('The report contains an unsupported font character U+'+point.toString(16).toUpperCase()+'. Use supported Latin text for this PDF.');}}

function lines(text,width,size,face){
  const output=[];
  for(const paragraph of clean(text).split(/\n\s*\n/)){
    if(!paragraph.trim())continue;
    const pieces=paragraph.replace(/\n/g,' ').trim().split(/\s+/);let line='';
    for(const word of pieces){
      if(textWidth(word,size,face)>width){
        if(line){output.push(line);line='';}
        let part='';
        for(const char of word){if(part&&textWidth(part+char,size,face)>width){output.push(part);part='';}part+=char;}
        line=part;continue;
      }
      const next=line?line+' '+word:word;
      if(line&&textWidth(next,size,face)>width){output.push(line);line=word;}else line=next;
    }
    if(line)output.push(line);
    output.push(null);
  }
  if(output.at(-1)===null)output.pop();return output;
}

function check(dossier,sectionCount=22){
  if(!dossier||dossier.version!==1||!Number.isInteger(dossier.ideaId)||dossier.ideaId<1||dossier.ideaId>100)fail('A versioned business dossier with a valid idea ID is required.');
  if(typeof dossier.title!=='string'||!dossier.title.trim()||dossier.title.length>300)fail('A concise report title is required.');
  if(!Number.isFinite(Date.parse(dossier.generatedAt)))fail('A valid report generation date is required.');
  if(!Array.isArray(dossier.sections)||dossier.sections.length!==sectionCount)fail(sectionCount===22?'A detailed report requires all 22 analysis sections.':'The pitch requires all '+sectionCount+' sections.');
  const ids=new Set();
  if(!Array.isArray(dossier.sources)||dossier.sources.length>160)fail('A bounded public source registry is required.');
  const sources=new Map(dossier.sources.map(source=>{
    const url=safeSourceUrl(source?.url);
    if(!url||new URL(url).hostname.startsWith('[')||typeof source.id!=='string'||!/^(?:S\d{3}|P\d{3}S\d{2}|W00[1-4])$/.test(source.id))fail('The report contains an invalid public source.','pdf_source');
    return [source.id,{...source,url}];
  }));
  if(sources.size!==(dossier.sources||[]).length)fail('Report sources must have unique IDs.');
  for(const section of dossier.sections){
    if(!section||typeof section.id!=='string'||ids.has(section.id)||!section.id||typeof section.title!=='string'||!section.title.trim()||section.title.length>120)fail('Each report section requires a unique ID and concise title.');
    ids.add(section.id);
    if(typeof section.body!=='string'||!section.body.trim())fail('Section '+section.id+' has no content.');
    if(!Array.isArray(section.sourceIds)||section.sourceIds.length>160||section.sourceIds.some(id=>!sources.has(id)))fail('Section '+section.id+' references unavailable sources.');
    const table=section.table||{columns:[],rows:[]};
    if(!Array.isArray(table.columns)||!Array.isArray(table.rows)||table.columns.length>12||table.rows.length>1000||table.columns.some(cell=>typeof cell!=='string')||table.rows.some(row=>!Array.isArray(row)||row.length>12||row.some(cell=>typeof cell!=='string')))fail('Section '+section.id+' has an invalid table.');
  }
  return sources;
}

class Pdf {
  constructor(){this.objects=[null];}
  reserve(){this.objects.push(null);return this.objects.length-1;}
  set(id,value){this.objects[id]=Buffer.isBuffer(value)?value:Buffer.from(value,'ascii');return id;}
  add(value){return this.set(this.reserve(),value);}
  stream(bytes,extra=''){const compressed=deflateSync(bytes);return this.add(Buffer.concat([Buffer.from('<< /Length '+compressed.length+' /Filter /FlateDecode '+extra+' >>\nstream\n'),compressed,Buffer.from('\nendstream')]));}
  bytes(root,info){
    const parts=[Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n','latin1')],offsets=[0];let offset=parts[0].length;
    for(let id=1;id<this.objects.length;id++){
      if(!this.objects[id])fail('The report PDF contains an unresolved object.');
      offsets.push(offset);const object=Buffer.concat([Buffer.from(id+' 0 obj\n'),this.objects[id],Buffer.from('\nendobj\n')]);parts.push(object);offset+=object.length;
    }
    const xref=offset;parts.push(Buffer.from('xref\n0 '+this.objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(value=>String(value).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+this.objects.length+' /Root '+root+' 0 R /Info '+info+' 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'));
    return Buffer.concat(parts);
  }
}

function embed(pdf,face){
  const characters=[...face.used].sort((a,b)=>a-b),highest=characters.at(-1),map=Buffer.alloc((highest+1)*2);
  for(const point of characters)map.writeUInt16BE(face.glyph(point),point*2);
  const file=pdf.stream(face.bytes,'/Length1 '+face.bytes.length),cidmap=pdf.stream(map);
  const descriptor=pdf.add('<< /Type /FontDescriptor /FontName /'+face.name+' /Flags 32 /FontBBox ['+face.bbox.join(' ')+'] /ItalicAngle 0 /Ascent '+face.ascent+' /Descent '+face.descent+' /CapHeight '+face.ascent+' /StemV 80 /FontFile2 '+file+' 0 R >>');
  const widths=characters.map(point=>point+' ['+Math.round(face.width(point))+']').join(' ');
  const cid=pdf.add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /'+face.name+' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor '+descriptor+' 0 R /CIDToGIDMap '+cidmap+' 0 R /DW 600 /W ['+widths+'] >>');
  let unicode='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
  for(let start=0;start<characters.length;start+=100){const batch=characters.slice(start,start+100);unicode+=batch.length+' beginbfchar\n'+batch.map(point=>'<'+hex16(point)+'> <'+hex16(point)+'>').join('\n')+'\nendbfchar\n';}
  unicode+='endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
  const toUnicode=pdf.stream(Buffer.from(unicode));
  return pdf.add('<< /Type /Font /Subtype /Type0 /BaseFont /'+face.name+' /Encoding /Identity-H /DescendantFonts ['+cid+' 0 R] /ToUnicode '+toUnicode+' 0 R >>');
}

function page(fonts){
  const commands=[],annotations=[];
  const color=(values,stroke=false)=>commands.push(values.map(fmt).join(' ')+(stroke?' RG':' rg'));
  const text=(value,x,y,size=11,{bold=false,tint=INK}={})=>{
    const content=clean(value),face=bold?fonts.bold:fonts.regular;assertGlyphs(content,face);
    for(const char of content)face.used.add(char.codePointAt(0));
    color(tint);commands.push('BT /'+(bold?'F2':'F1')+' '+fmt(size)+' Tf 1 0 0 1 '+fmt(x)+' '+fmt(HEIGHT-y)+' Tm <'+Array.from(content).map(char=>hex16(char.codePointAt(0))).join('')+'> Tj ET');
  };
  const rule=(y,start=MARGIN,end=WIDTH-MARGIN,tint=LINE)=>{color(tint,true);commands.push('.6 w '+fmt(start)+' '+fmt(HEIGHT-y)+' m '+fmt(end)+' '+fmt(HEIGHT-y)+' l S');};
  const rect=(x,y,width,height,tint)=>{color(tint);commands.push([x,HEIGHT-y-height,width,height].map(fmt).join(' ')+' re f');};
  const paragraph=(value,x,y,width,size=11,{bold=false,tint=INK,leading=size*1.42,gap=size*.6}={})=>{
    for(const line of lines(value,width,size,bold?fonts.bold:fonts.regular)){if(line===null)y+=gap;else{text(line,x,y,size,{bold,tint});y+=leading;}}return y;
  };
  return {commands,annotations,text,rule,rect,paragraph};
}

function base(target,number,title){
  target.text('BUSINESSENGINE',MARGIN,37,8.5,{bold:true,tint:ACCENT});
  const short=clean(title).length>68?clean(title).slice(0,65)+'...':clean(title);
  target.text(short,MARGIN,HEIGHT-27,7.5,{tint:MUTED});
  target.rule(HEIGHT-43);
}

function sectionTable(table,fonts,width,size){
  if(!table?.columns?.length)return {height:0,rows:[]};
  const cellWidth=width/table.columns.length;
  const rows=[table.columns,...table.rows].map((row,index)=>{
    const face=index===0?fonts.bold:fonts.regular;
    const cells=row.map(cell=>lines(cell,cellWidth-14,size,face));
    return {cells,height:Math.max(...cells.map(cell=>cell.length))*size*1.3+14};
  });
  return {height:rows.reduce((sum,row)=>sum+row.height,0)+18,rows,cellWidth};
}

function sectionLayout(section,fonts){
  if(!section||typeof section.id!=='string'||typeof section.title!=='string'||!section.title.trim()||section.title.length>120||typeof section.body!=='string'||!section.body.trim())fail('A report section needs a title and non-empty content.');
  if(!Array.isArray(section.sourceIds)||section.sourceIds.length>160)fail('A report section needs a bounded list of distinct source IDs.');
  const table=section.table||{columns:[],rows:[]};
  if(!Array.isArray(table.columns)||!Array.isArray(table.rows)||table.columns.length>12||table.rows.length>1000||table.columns.some(cell=>typeof cell!=='string')||table.rows.some(row=>!Array.isArray(row)||row.length>12||row.some(cell=>typeof cell!=='string')))fail('Section '+section.id+' has an invalid table.');
  const fitted=normalizeDossierTable(table);
  assertGlyphs(clean(section.title),fonts.bold);assertGlyphs(clean(section.title),fonts.regular);assertGlyphs(clean(section.body),fonts.regular);
  table.columns.forEach(cell=>assertGlyphs(clean(cell),fonts.bold));table.rows.forEach(row=>row.forEach(cell=>assertGlyphs(clean(cell),fonts.regular)));
  if(lines(section.title,CONTENT-82,10.2,fonts.regular).length>2)fail('Section title '+section.id+' is too long for the contents page.');
  const bodyStart=112+lines(section.title,CONTENT,20,fonts.bold).reduce((sum,line)=>sum+(line===null?12:25),0)+15;
  const referenceRows=Math.ceil(Math.min(section.sourceIds.length,12)/3),referenceHeight=section.sourceIds.length?27+referenceRows*13:27;
  const end=HEIGHT-61-referenceHeight;
  for(const size of [11,10.75,10.5]){
    const bodyLines=lines(section.body,CONTENT,size,fonts.regular),leading=size*1.39,gap=size*.52;
    const bodyHeight=bodyLines.reduce((sum,line)=>sum+(line===null?gap:leading),0),fittedTable=sectionTable(fitted,fonts,CONTENT,8.4);
    if(bodyStart+bodyHeight+fittedTable.height<=end)return {size,bodyLines,leading,gap,table:fittedTable,bodyStart,bodyEnd:bodyStart+bodyHeight+fittedTable.height,referenceHeight,contentEnd:end};
  }
  const size=11,bodyLines=lines(section.body,CONTENT,size,fonts.regular);
  return {size,bodyLines,leading:size*1.39,gap:size*.52,table:sectionTable(fitted,fonts,CONTENT,8.4),bodyStart,referenceHeight,contentEnd:end};
}

function renderSectionPages(section,{fonts,sources,title,firstPage,sectionNumber,sectionLabel='ANALYSIS',evidenceLabel}){
  const layout=sectionLayout(section,fonts),output=[],references=[...new Set(section.sourceIds)].map(id=>({id,...sources.get(id)}));
  const footnotes=references.slice(0,12);let target,y;
  function next(){
    target=page(fonts);base(target,firstPage+output.length,title);
    target.text(sectionLabel+'  /  '+String(sectionNumber).padStart(2,'0')+(output.length?'  /  CONTINUED':''),MARGIN,79,8.5,{bold:true,tint:ACCENT});
    target.paragraph(section.title,MARGIN,112,CONTENT,20,{bold:true,leading:25});y=layout.bodyStart;output.push(target);
  }
  next();
  for(const line of layout.bodyLines){
    const height=line===null?layout.gap:layout.leading;
    if(y+height>layout.contentEnd)next();
    if(line!==null)target.text(line,MARGIN,y,layout.size);y+=height;
  }
  y+=8;
  const rowLeading=8.4*1.3;
  function draw(cells,offset,count,header){
    const height=count*rowLeading+14;
    if(header)target.rect(MARGIN,y-8,CONTENT,height,[.94,.94,.98]);
    cells.forEach((cell,column)=>cell.slice(offset,offset+count).forEach((line,lineIndex)=>target.text(line||'',MARGIN+column*layout.table.cellWidth+7,y+lineIndex*rowLeading+4,8.4,{bold:header,tint:header?ACCENT:INK})));
    y+=height;target.rule(y-8);
  }
  const header=layout.table.rows[0];
  for(const [rowIndex,row] of layout.table.rows.entries()){
    const length=Math.max(1,...row.cells.map(cell=>cell.length));let offset=0;
    while(offset<length){
      let available=Math.floor((layout.contentEnd-y-14)/rowLeading);
      if(available<1){
        next();
        if(rowIndex>0&&header&&header.height+rowLeading+14<layout.contentEnd-y)draw(header.cells,0,Math.max(1,...header.cells.map(cell=>cell.length)),true);
        available=Math.floor((layout.contentEnd-y-14)/rowLeading);
      }
      const count=Math.min(length-offset,available);draw(row.cells,offset,count,rowIndex===0);offset+=count;
    }
  }
  const bodyEnd=Math.min(y,layout.contentEnd);
  function links(page,items,top){
    items.forEach((source,index)=>{
      const x=MARGIN+index%3*(CONTENT/3),y=top+Math.floor(index/3)*13;
      let host=new URL(source.url).hostname.replace(/^www\./,'');if(host.length>23)host=host.slice(0,20)+'...';
      const label=source.id+'  '+host;page.text(label,x,y,7.5,{tint:ACCENT});
      page.annotations.push({rect:[x,y-9,x+Math.min(CONTENT/3-6,textWidth(label,7.5,fonts.regular)+3),y+3],url:source.url});
    });
  }
  for(const page of output){
    const top=HEIGHT-61-layout.referenceHeight+15;
    page.rule(top-12);page.text(evidenceLabel||(footnotes.length?'EVIDENCE LINKS  /  source IDs used in this section':'EVIDENCE STATUS  /  assumptions and open questions require validation'),MARGIN,top,7.7,{bold:true,tint:MUTED});links(page,footnotes,top+17);
  }
  for(let offset=12;offset<references.length;offset+=120){next();target.text('ADDITIONAL EVIDENCE LINKS',MARGIN,y,9,{bold:true,tint:MUTED});links(target,references.slice(offset,offset+120),y+24);}
  return {pages:output,fontSize:layout.size,bodyStart:layout.bodyStart,bodyEnd,contentEnd:layout.contentEnd};
}

/** Validate renderability, never impose word counts or one-page chapters. */
export function validateDossierSectionLayout(section,{sources=[]}={}){
  if(!(sources instanceof Map)&&!Array.isArray(sources))fail('A public source registry is required for section validation.');
  const registry=sources instanceof Map?sources:new Map(sources.map(source=>[source.id,source]));
  for(const id of section.sourceIds){const source=registry.get(id);if(!source||!safeSourceUrl(source.url)||new URL(source.url).hostname.startsWith('['))fail('Section '+section.id+' references unavailable public sources.');}
  const {pages,...layout}=renderSectionPages(section,{fonts:freshFonts(),sources:registry,title:section.title,firstPage:1,sectionNumber:1});
  return {...layout,pageCount:pages.length};
}

function coverPage(dossier,options,fonts){
  const title=clean(dossier.title),brief={...dossier.brief,...options};
  const cover=page(fonts);base(cover,1,title);
  cover.rect(MARGIN,83,42,5,ACCENT);cover.text(options.documentType||(options.pitchType?'PROJECT PITCH / '+options.pitchType.toUpperCase():'DETAILED BUSINESS ANALYSIS'),MARGIN,122,10,{bold:true,tint:ACCENT});
  const titleBottom=cover.paragraph(title,MARGIN,183,CONTENT,30,{bold:true,leading:38});
  if(titleBottom>440)fail('The report title is too long to fit the cover.');
  cover.text(options.snapshotLabel||(options.pitchType?'SAVED PROJECT SNAPSHOT':'IDEA '+String(dossier.ideaId).padStart(3,'0')+'  /  PRODUCT MARKET FIT'),MARGIN,475,10,{bold:true,tint:ACCENT});
  let coverY=cover.paragraph(clean(brief.name||options.projectName||'Business proposal'),MARGIN,509,CONTENT,14,{bold:true,leading:19});
  coverY=cover.paragraph([brief.industry,brief.region].filter(Boolean).join('  /  '),MARGIN,coverY+12,CONTENT,11,{tint:MUTED,leading:16});
  if(coverY>616)fail('The project metadata is too long to fit the report cover.');
  cover.rule(646);cover.text(options.metadataLabel||'RESEARCH SNAPSHOT',MARGIN,675,8,{bold:true,tint:ACCENT});
  const metadataEnd=cover.paragraph(clean(dossier.generatedAt).slice(0,10)+'  |  '+clean(dossier.provider||'AI')+'  |  '+clean(dossier.model||'Saved analysis'),MARGIN,697,CONTENT,9,{tint:MUTED,leading:12});
  if(metadataEnd>727)fail('The saved model metadata is too long for the report cover.');
  cover.paragraph(options.evidenceNotice||'Evidence, estimates and open questions are separated throughout this report. Financial forecasts and market sizing remain hypotheses until validated with customers and attributable data.',MARGIN,732,CONTENT,9,{tint:MUTED,leading:13});
  return {cover,titleBottom,metadataEnd,projectMetadataEnd:coverY};
}

/** Validate entered cover metadata before starting any paid work. */
export function validateDossierCoverLayout(dossier,options={}){
  if(!dossier||typeof dossier.title!=='string'||!dossier.title.trim()||dossier.title.length>300||!Number.isFinite(Date.parse(dossier.generatedAt)))fail('A report title and valid generation date are required for the cover.');
  const {titleBottom,metadataEnd,projectMetadataEnd}=coverPage(dossier,options,freshFonts());
  return {titleBottom,metadataEnd,projectMetadataEnd,pageCount:1};
}

/** Render a validated detailed dossier as a real, self-contained PDF with content-driven pagination. */
export function renderDossierPdf(dossier,options={}){
  return renderReportPdf(dossier,options,22);
}

export function renderPitchPdf(pitch){
  if(!['marketing','sales','investor'].includes(pitch.kind)||!Array.isArray(pitch.sections)||pitch.sections.length!==6)fail('A pitch requires its six sections and audience.');
  return renderReportPdf({...pitch,version:1,ideaId:1,sources:[],sections:pitch.sections.map((section,index)=>({id:'pitch_'+index,title:section.title,body:section.body,sourceIds:[]}))},{pitchType:pitch.kind},6);
}

export function renderPilotReportPdf(report){
  if(!Array.isArray(report.sections)||report.sections.length!==6)fail('A pilot report requires all six saved-ledger sections.');
  return renderReportPdf(report,{sectionLabel:'PILOT RECORD',evidenceLabel:'OWNER-RECORDED EVIDENCE / not independently verified',documentType:'PAID PILOT / PROGRESS AND OUTCOME',snapshotLabel:'OWNER-RECORDED PILOT SNAPSHOT',metadataLabel:'REPORT SNAPSHOT',subject:'Owner-recorded paid-pilot progress and outcome',evidenceNotice:'Owner-recorded progress and measurements, not independently verified. This report is not an invoice, payment confirmation or signed agreement. Review all free-text evidence before sharing.'},6);
}

function renderReportPdf(dossier,options,sectionCount){
  const sources=check(dossier,sectionCount),fonts=freshFonts(),pages=[];
  const title=clean(dossier.title);
  pages.push(coverPage(dossier,options,fonts).cover);

  const contents=page(fonts);base(contents,2,title);contents.text('REPORT NAVIGATION',MARGIN,84,9,{bold:true,tint:ACCENT});contents.text('Contents',MARGIN,119,25,{bold:true});pages.push(contents);
  dossier.sections.forEach((section,index)=>{
    const first=pages.length;
    const y=158+index*26.5,label=String(index+1).padStart(2,'0');
    contents.text(label,MARGIN,y,9,{bold:true,tint:ACCENT});
    const titleLines=lines(section.title,CONTENT-82,10.2,fonts.regular);
    if(titleLines.length>2)fail('Section title '+section.id+' is too long for the contents page.');
    titleLines.forEach((line,offset)=>contents.text(line||'',MARGIN+32,y+offset*11,10.2));
    contents.text(String(first+1).padStart(2,'0'),WIDTH-MARGIN-17,y,9,{bold:true,tint:MUTED});
    contents.annotations.push({rect:[MARGIN,y-12,WIDTH-MARGIN,y+12],page:first});
    pages.push(...renderSectionPages(section,{fonts,sources,title,firstPage:first+1,sectionNumber:index+1,sectionLabel:options.sectionLabel,evidenceLabel:options.evidenceLabel}).pages);
  });
  pages.forEach((target,index)=>target.text(String(index+1).padStart(2,'0')+' / '+pages.length,WIDTH-MARGIN-43,HEIGHT-27,8,{tint:MUTED}));

  const pdf=new Pdf(),catalog=pdf.reserve(),pageTree=pdf.reserve(),pageIds=pages.map(()=>pdf.reserve());
  const regular=embed(pdf,fonts.regular),bold=embed(pdf,fonts.bold);
  pages.forEach((item,index)=>{
    const stream=pdf.stream(Buffer.from(item.commands.join('\n'),'ascii'));
    const annotations=item.annotations.map(annotation=>{
      const [left,top,right,bottom]=annotation.rect,rect=[left,HEIGHT-bottom,right,HEIGHT-top].map(fmt).join(' ');
      const action=annotation.url?'/A << /S /URI /URI '+pdfString(annotation.url)+' >>':'/Dest ['+pageIds[annotation.page]+' 0 R /Fit]';
      return pdf.add('<< /Type /Annot /Subtype /Link /Rect ['+rect+'] /Border [0 0 0] '+action+' >>');
    });
    pdf.set(pageIds[index],'<< /Type /Page /Parent '+pageTree+' 0 R /MediaBox [0 0 '+fmt(WIDTH)+' '+fmt(HEIGHT)+'] /Resources << /Font << /F1 '+regular+' 0 R /F2 '+bold+' 0 R >> >> /Contents '+stream+' 0 R'+(annotations.length?' /Annots ['+annotations.map(id=>id+' 0 R').join(' ')+']':'')+' >>');
  });
  pdf.set(pageTree,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] >>');
  pdf.set(catalog,'<< /Type /Catalog /Pages '+pageTree+' 0 R /PageLayout /OneColumn /Lang (en) >>');
  const info=pdf.add('<< /Title <'+utf16(title)+'> /Author (BusinessEngine) /Subject '+pdfString(options.subject||(options.pitchType?'Project pitch':'Detailed business analysis and validation plan'))+' /Creator (BusinessEngine dossier renderer v1) >>');
  const bytes=pdf.bytes(catalog,info);
  const fileName='business-plan-'+String(dossier.ideaId).padStart(3,'0')+'-'+title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70).toLowerCase()+'.pdf';
  return {bytes,pageCount:pages.length,fileName};
}
