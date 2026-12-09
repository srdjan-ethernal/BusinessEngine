import test from 'node:test';
import assert from 'node:assert/strict';
import {generateStage,agentDefinitions} from '../server/engine.mjs';

test('later simulated stages keep actual PMF plans and respect the previous selected IDs', () => {
  const ideas=Array.from({length:100},(_,index)=>({id:index+1,name:'Researched offer '+(index+1),score:70,price:220,investment:4000,monthlyCash:600,icp:'Actual target buyer',plan:{executiveSummary:'Stored AI plan',problem:'Actual researched problem',solution:'Actual proposed solution',businessModel:'A documented offer',goToMarket:'Pilot customers',sourceIds:['S001','S002']},provider:'openai'}));
  const record={params:{name:'Researched project',industry:'Robotics and automation',capital:50000,roi:18,region:'Serbia',advantages:'Engineering team'},results:{1:{provider:'openai',ideas,selectedIds:ideas.slice(50).map(idea=>idea.id)}}};
  for (const stage of [2,3,4]) {
    const previous=new Set(record.results[stage-1].selectedIds);
    const output=generateStage(record,stage,'2026-12-08T12:00:00Z');
    assert.equal(output.provider,'simulation');
    assert.equal(output.ideas.length,previous.size);
    assert.ok(output.ideas.every(idea=>previous.has(idea.id)&&idea.name==='Researched offer '+idea.id&&idea.plan.executiveSummary==='Stored AI plan'&&idea.icp==='Actual target buyer'));
    assert.equal(output.selectedIds.length,stage===4?previous.size:Math.max(1,Math.ceil(previous.size/2)));
    assert.ok(Object.values(output.evaluations).every(ratings=>ratings.length===agentDefinitions.length&&ratings.every(r=>r.provider==='simulation'&&!['robotics','government'].includes(r.id))));
    record.results[stage]=output;
  }
});
