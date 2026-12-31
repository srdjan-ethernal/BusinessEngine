import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPlanCount,projectFunnelCount} from '../server/project-parameters.mjs';
import {generateStage} from '../server/engine.mjs';

test('new FORGE uses 10 → 6 → 4 → 2 while one founder idea and legacy saved funnels retain their own semantics',()=>{
 const params={name:'Synthetic B2B AI',industry:'Industrial AI',region:'Europe',capital:100000,roi:18,forgePolicyVersion:1,agentIds:['finance']};
 assert.equal(projectPlanCount(params),10);assert.deepEqual([1,2,3,4].map(stage=>projectFunnelCount(params,stage)),[10,6,4,2]);
 assert.deepEqual([1,2,3,4].map(stage=>projectFunnelCount({...params,planCount:1},stage)),[1,1,1,1]);assert.throws(()=>projectPlanCount({...params,planCount:100}),/1–10/);
 for(const count of [1,7,10]){const record={id:'funnel',params:{...params,planCount:count},results:{}};for(const stage of [1,2,3,4]){const output=generateStage(record,stage,'2026-12-01T12:00:00Z');assert.equal(output.ideas.length,projectFunnelCount(record.params,stage));assert.equal(output.selectedIds.length,projectFunnelCount(record.params,Math.min(4,stage+1)));record.results[stage]=output;}}
 const legacy={...params,forgePolicyVersion:undefined,planCount:100};assert.deepEqual([1,2,3,4].map(stage=>projectFunnelCount(legacy,stage)),[100,50,25,13]);
});
