import test from 'node:test';
import assert from 'node:assert/strict';
import {INPUTS,computeFinance,validateFinanceModel,financeCsv} from '../server/finance-model.mjs';
import {financialModel} from './fixtures/finance.mjs';

test('integer cash model separates sales, delayed receipts, profit, capex and working capital across year boundaries',()=>{
 const input=financialModel(),before=JSON.stringify(input),result=computeFinance(input),base=result.scenarios.base;
 assert.deepEqual(base.months.map(m=>m.month),['2026-12','2027-01','2027-02']);
 assert.deepEqual(base.months.map(m=>m.closingCashCents),[-10000,30000,70000]);
 assert.deepEqual(base.months.map(m=>m.receiptsCents),[0,100000,100000]);
 assert.equal(base.summary.revenueCents,300000);assert.equal(base.summary.receiptsCents,200000);
 assert.equal(base.summary.operatingProfitCents,120000);assert.equal(base.summary.netCashCents,-30000);
 assert.equal(base.summary.closingReceivablesCents,100000);assert.equal(base.summary.fundingGapCents,10000);
 assert.equal(base.summary.firstNegativeCashMonth,'2026-12');assert.equal(base.summary.breakEvenMonthlyUnits,4);assert.equal(base.summary.operatingMarginPercent,40);
 assert.equal(result.scenarios.upside.summary.fundingGapCents,50000,'Higher sales can need more working capital before cash collection');
 assert.equal(JSON.stringify(input),before);
});
test('zero sales, no contribution, zero cash, instant collection and a delay beyond the horizon remain explicit',()=>{
 const model=financialModel();for(const s of Object.values(model.scenarios)){s.monthlyUnits.value=0;s.priceCents.value=0;s.variableCostCents.value=0;s.capexCents.value=0;s.fixedCostsCents.value=0;s.initialCashCents.value=0;s.collectionDelayMonths.value=0;}
 let r=computeFinance(model).scenarios.base;assert.equal(r.summary.revenueCents,0);assert.equal(r.summary.closingCashCents,0);assert.equal(r.summary.firstNegativeCashMonth,null);assert.equal(r.summary.breakEvenMonthlyUnits,null);assert.equal(r.summary.operatingMarginPercent,null);
 model.scenarios.base.priceCents.value=100;model.scenarios.base.monthlyUnits.value=3;r=computeFinance(model).scenarios.base;assert.equal(r.summary.receiptsCents,900);assert.equal(r.summary.closingReceivablesCents,0);
 model.scenarios.base.collectionDelayMonths.value=12;r=computeFinance(model).scenarios.base;assert.equal(r.summary.receiptsCents,0);assert.equal(r.summary.closingReceivablesCents,900);
 model.scenarios.base.variableCostCents.value=101;r=computeFinance(model).scenarios.base;assert.equal(r.summary.breakEvenMonthlyUnits,null);assert.equal(r.summary.operatingProfitCents,-9);
});
test('sensitivity changes one base assumption at a time and uses the same calculator and whole-unit rounding',()=>{
 const m=financialModel(),r=computeFinance(m),price=r.sensitivity.find(s=>s.key==='priceCents');
 assert.equal(price.cases[0].inputValue,8000);assert.equal(price.cases[0].summary.operatingProfitCents,60000);assert.equal(price.cases[0].summary.closingCashCents,30000);
 for(const stress of r.sensitivity)for(const c of stress.cases){const changed=structuredClone(m);changed.scenarios.base[stress.key].value=c.inputValue;assert.deepEqual(c.summary,computeFinance(changed).scenarios.base.summary);}
 assert.deepEqual(price.cases[1].summary,r.scenarios.base.summary);
});
test('inputs retain units, period and provenance; strings, incomplete scenarios and forged fields are rejected',()=>{
 assert.equal(INPUTS.priceCents.unit,'currency minor units / unit');assert.equal(INPUTS.fixedCostsCents.period,'each model month');
 for(const edit of [m=>{m.scenarios.base.priceCents.value='100';},m=>{m.scenarios.base.priceCents.value=-1;},m=>{m.scenarios.base.monthlyUnits.value=1.5;},m=>{m.scenarios.base.collectionDelayMonths.value=13;},m=>{m.scenarios.base.priceCents.note='';},m=>{m.scenarios.base.priceCents.origin='verified';},m=>{delete m.scenarios.upside;},m=>{m.scenarios.base.priceCents.actorId='forged';},m=>{m.currency='RSD';},m=>{m.startMonth='2026-13';},m=>{m.horizonMonths=25;},m=>{m.candidateId='1';}]){const m=financialModel();edit(m);assert.throws(()=>validateFinanceModel(m),e=>e.status===400);}
 const normalized=validateFinanceModel(financialModel());assert.equal(normalized.scenarios.base.priceCents.origin,'founder_input');assert.notEqual(normalized.scenarios.base,normalized.scenarios.downside);
});
test('maximum supported inputs remain exact safe integers throughout a 24-month projection and sensitivity',()=>{
 const m=financialModel();m.horizonMonths=24;for(const s of Object.values(m.scenarios))for(const [key,d]of Object.entries(INPUTS))s[key].value=d.max;
 const r=computeFinance(m);for(const s of Object.values(r.scenarios))for(const month of s.months)for(const [key,value]of Object.entries(month))if(key!=='month')assert.ok(Number.isSafeInteger(value),key);
 for(const stress of r.sensitivity)for(const c of stress.cases)assert.ok(Number.isSafeInteger(c.summary.closingCashCents));
});
test('CSV exports exact minor-unit calculations and provenance and neutralizes formula-like text',()=>{
 const data=financialModel();data.title='=HYPERLINK("https://example.test")';data.scenarios.base.priceCents.note=' \t+cmd|example';
 const csv=financeCsv({version:2,data,result:computeFinance(data)});
 assert.ok(csv.startsWith('\uFEFF'));assert.match(csv,/"projection","2","base","2026-12","closingCashCents","-10000"/);
 assert.match(csv,/'=HYPERLINK/);assert.match(csv,/' \t\+cmd/);assert.match(csv,/"assumption","2","base","","priceCents","10000","EUR minor units"/);assert.match(csv,/not actual revenue/);
});
