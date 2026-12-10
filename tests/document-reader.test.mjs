import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {readStartingDocument} from '../server/document-reader.mjs';
import {renderDossierPdf} from '../server/dossier-pdf.mjs';
import {DOSSIER_SECTIONS} from '../server/dossier-spec.mjs';

test('text uploads preserve readable UTF-8/UTF-16 and reject unsupported or empty files',async()=>{
 const text='A supplied business plan — korisnički dokument.';
 assert.equal((await readStartingDocument(new TextEncoder().encode(text),'plan.md')).text,text);
 assert.equal((await readStartingDocument(Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')]),'plan.txt')).text,text);
 await assert.rejects(async()=>readStartingDocument(new Uint8Array(),'empty.txt'),/non-empty/);
 await assert.rejects(async()=>readStartingDocument(new TextEncoder().encode('text'),'file.exe'),/PDF, DOCX/);
 await assert.rejects(readStartingDocument(new TextEncoder().encode('not PDF'),'file.pdf'),/not a PDF/);
 await assert.rejects(readStartingDocument(new TextEncoder().encode('   '),'empty.txt'),/no readable text/);
});
test('PDF uploads are read locally with their actual page count and complete text',async()=>{
 const sources=[{id:'S001',url:'https://example.org/evidence'}],sections=DOSSIER_SECTIONS.map(spec=>({...spec,body:'A supplied '+spec.id+' business analysis paragraph with measurable assumptions.',sourceIds:['S001'],table:{columns:[],rows:[]}}));
 const pdf=renderDossierPdf({version:1,ideaId:1,title:'Document reading test',generatedAt:new Date().toISOString(),sections,sources});
 const result=await readStartingDocument(pdf.bytes,'plan.pdf');assert.equal(result.pages,24);assert.match(result.text,/executive_summary/);assert.match(result.text,/due_diligence/);
});
test('DOCX extraction preserves document text and rejects oversized ZIP contents before decompression',async()=>{
 const zip=new JSZip();zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Customer supplied GTM strategy and EUR 5000 pilot offer.</w:t></w:r></w:p></w:body></w:document>');
 const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});assert.match((await readStartingDocument(bytes,'strategy.docx')).text,/EUR 5000/);
 const invalid=Buffer.from(bytes),central=invalid.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));invalid.writeUInt32LE(40*1024*1024,central+24);await assert.rejects(readStartingDocument(invalid,'large.docx'),/fewer embedded files/);
});
