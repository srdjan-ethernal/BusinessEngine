const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

test('annual proposal exports retain unknown cash ROI and payback instead of deriving a loss from null',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const start=source.indexOf('function financial(x)');
 const end=source.indexOf('\nfunction ',start+1);
 const context=vm.createContext({state:{params:{roi:18}}});
 vm.runInContext(source.slice(start,end),context);
 const annual=context.financial({price:12000,preorders:0,investment:50000,monthlyCash:null,cashFlowKnown:false});
 assert.equal(annual.revenue,null);assert.equal(annual.roi,null);assert.equal(annual.payback,null);
 const legacy=context.financial({price:100,preorders:4,investment:10000,monthlyCash:1000});
 assert.equal(legacy.revenue,400);assert.equal(legacy.roi,80);assert.equal(legacy.payback,10);
});
