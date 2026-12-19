import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {assets,publicDownloads} from '../scripts/assets.mjs';
const exec=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url));
test('portable Worker packaging preserves the downloadable PDF bytes and serves text assets normally',async t=>{
 const fixture=await mkdtemp(join(tmpdir(),'forge-brochure-worker-'));t.after(()=>rm(fixture,{recursive:true,force:true}));
 // Synthetic hosting binding exists only in this isolated build fixture.
 for(const name of [...assets,'scripts/build.mjs','scripts/assets.mjs','server/api.mjs','server/engine.mjs']){const dest=join(fixture,name);await mkdir(dirname(dest),{recursive:true});await cp(join(root,name),dest);}
 await cp(join(root,'drizzle'),join(fixture,'drizzle'),{recursive:true});await mkdir(join(fixture,'.openai'));await writeFile(join(fixture,'.openai/hosting.json'),JSON.stringify({project_id:'synthetic-brochure-test',d1:'DB'}));await writeFile(join(fixture,'package.json'),' {"type":"module"}');
 await exec(process.execPath,[join(fixture,'scripts/build.mjs')],{cwd:fixture});const worker=(await import(pathToFileURL(join(fixture,'dist/server/index.js')).href)).default;
 const path='/'+publicDownloads[0],get=method=>worker.fetch(new Request('https://worker.test'+path,{method}),{}),r=await get('GET');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/pdf');assert.equal(r.headers.get('content-disposition'),'attachment; filename="FORGE-Product-Brochure.pdf"');assert.deepEqual(Buffer.from(await r.arrayBuffer()),await readFile(join(root,publicDownloads[0])));
 const head=await get('HEAD');assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);assert.equal((await get('POST')).status,405);
 const landing=await worker.fetch(new Request('https://worker.test/marketing.html'),{});assert.equal(landing.headers.get('content-type'),'text/html; charset=utf-8');assert.match(await landing.text(),/From business ideas to/);
 assert.equal((await worker.fetch(new Request('https://worker.test/downloads/private-export.json'),{})).status,404);
});
