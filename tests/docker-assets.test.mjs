import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {assets} from '../scripts/assets.mjs';

test('every served asset is present in the Docker package, including assets added to authenticated and demo workspaces',async()=>{
 const docker=await readFile(new URL('../Dockerfile',import.meta.url),'utf8'),sources=[];
 for(const line of docker.split(/\r?\n/)){if(!line.startsWith('COPY '))continue;const parts=line.split(/\s+/).slice(1).filter(p=>!p.startsWith('--'));parts.pop();sources.push(...parts);}
 for(const source of sources)await stat(new URL('../'+source,import.meta.url));
 for(const asset of assets)assert.ok(sources.some(source=>source===asset||source.endsWith('/')&&asset.startsWith(source)),'Served asset is missing from the Docker package: '+asset);
});
