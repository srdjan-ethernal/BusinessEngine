// Integer minor-unit calculations shared by preview, storage and export.
export const CALCULATOR_VERSION=1;
export const SCENARIOS=['base','downside','upside'];
export const ORIGINS=['founder_input','model_estimate','source_reference','experiment_observation'];
export const INPUTS={
 priceCents:{label:'Price per unit',unit:'currency minor units / unit',period:'per sale',max:100000000,money:true},
 variableCostCents:{label:'Variable cost per unit',unit:'currency minor units / unit',period:'per sale',max:100000000,money:true},
 monthlyUnits:{label:'Units sold per month',unit:'units',period:'each model month',max:1000000},
 fixedCostsCents:{label:'Fixed operating costs',unit:'currency minor units',period:'each model month',max:100000000000,money:true},
 capexCents:{label:'Initial capital expenditure',unit:'currency minor units',period:'first model month',max:100000000000,money:true},
 initialCashCents:{label:'Opening cash',unit:'currency minor units',period:'before first model month',max:100000000000,money:true},
 collectionDelayMonths:{label:'Payment collection delay',unit:'whole months',period:'after each sale month',max:12}
};
export const LIMITATIONS=[
 'Planning assumptions, not actual revenue, customer demand, confirmed receipts or a probability of success.',
 'Constant monthly unit sales and price; no seasonality, growth, capacity constraints, bad debt or opening receivables.',
 'Sales are recognized in the sale month. All customers pay in full after the specified whole-month delay. Variable and fixed costs are paid in the sale month; capital expenditure is paid in month one.',
 'Operating profit excludes capital expenditure, depreciation, taxes, VAT, interest, financing, dividends and any cost not entered. This is a narrow planning model, not a full set of accounts.',
 'One currency per version. No exchange rates, discounting, accounting reconciliation or links that change Sales receipts, AI budgets, approved prices or external actions.'
];
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
export function exactFields(value,keys,label='model'){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))fail('Unsupported '+label+' fields.');
}
const text=(v,label,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.length>max)fail('Enter a valid '+label+'.');return v.trim();};
export function validateFinanceModel(value){
 exactFields(value,['title','currency','startMonth','horizonMonths','thesisId','candidateId','scenarios']);
 if(!['EUR','USD','GBP'].includes(value.currency))fail('Choose EUR, USD or GBP. No currency conversion is performed.');
 if(typeof value.startMonth!=='string'||!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(value.startMonth))fail('Choose a start month between 2000 and 2099.');
 if(!Number.isInteger(value.horizonMonths)||value.horizonMonths<1||value.horizonMonths>24)fail('Choose a horizon from 1 to 24 months.');
 if(value.thesisId!==null&&(typeof value.thesisId!=='string'||!/^[a-f0-9-]{36}$/i.test(value.thesisId)))fail('Choose a saved thesis or no thesis.');
 if(value.candidateId!==null&&(!Number.isSafeInteger(value.candidateId)||value.candidateId<1||value.candidateId>100))fail('Choose a saved candidate or a project-level model.');
 exactFields(value.scenarios,SCENARIOS,'scenario');
 const scenarios={};
 for(const id of SCENARIOS){
  const scenario=value.scenarios[id];exactFields(scenario,Object.keys(INPUTS),'assumption');scenarios[id]={};
  for(const [key,definition]of Object.entries(INPUTS)){
   const input=scenario[key];exactFields(input,['value','origin','note'],'assumption provenance');
   if(!Number.isSafeInteger(input.value)||input.value<0||input.value>definition.max)fail(definition.label+' must be a whole number between 0 and '+definition.max+' in its stated unit.');
   if(!ORIGINS.includes(input.origin))fail('Record the origin of every assumption.');
   scenarios[id][key]={value:input.value,origin:input.origin,note:text(input.note,'assumption source / uncertainty',5,500)};
  }
 }
 return {title:text(value.title,'model title',3,160),currency:value.currency,startMonth:value.startMonth,horizonMonths:value.horizonMonths,thesisId:value.thesisId,candidateId:value.candidateId,scenarios};
}
function calculate(inputs,startMonth,horizon){
 const v=Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]));
 const revenue=v.priceCents*v.monthlyUnits,variable=v.variableCostCents*v.monthlyUnits,profit=revenue-variable-v.fixedCostsCents;
 let cash=v.initialCashCents,receivables=0;
 const months=Array.from({length:horizon},(_,index)=>{
  const receipts=index>=v.collectionDelayMonths?revenue:0,capex=index===0?v.capexCents:0,operatingCash=receipts-variable-v.fixedCostsCents,netCash=operatingCash-capex;
  cash+=netCash;receivables+=revenue-receipts;
  const [year,month]=startMonth.split('-').map(Number),date=new Date(Date.UTC(year,month-1+index,1));
  return {month:date.toISOString().slice(0,7),revenueCents:revenue,variableCostsCents:variable,fixedCostsCents:v.fixedCostsCents,operatingProfitCents:profit,receiptsCents:receipts,operatingCashCents:operatingCash,capexCents:capex,netCashCents:netCash,closingCashCents:cash,closingReceivablesCents:receivables};
 });
 const sum=key=>months.reduce((n,m)=>n+m[key],0),contribution=v.priceCents-v.variableCostCents,minCash=Math.min(v.initialCashCents,...months.map(m=>m.closingCashCents));
 return {months,summary:{revenueCents:sum('revenueCents'),variableCostsCents:sum('variableCostsCents'),fixedCostsCents:sum('fixedCostsCents'),operatingProfitCents:sum('operatingProfitCents'),receiptsCents:sum('receiptsCents'),netCashCents:sum('netCashCents'),openingCashCents:v.initialCashCents,closingCashCents:cash,closingReceivablesCents:receivables,minimumCashCents:minCash,fundingGapCents:Math.max(0,-minCash),firstNegativeCashMonth:months.find(m=>m.closingCashCents<0)?.month||null,contributionPerUnitCents:contribution,breakEvenMonthlyUnits:contribution>0?Math.ceil(v.fixedCostsCents/contribution):null,operatingMarginPercent:revenue>0?profit/revenue*100:null},warnings:[...(contribution<=0?['Unit contribution is zero or negative; this model has no finite unit break-even threshold.']:[]),...(minCash<0?['Projected cash turns negative. The funding gap is the minimum additional opening cash needed under these assumptions, without interest.']:[]),...(receivables>0?['Some modeled revenue is still uncollected at the end of the horizon.']:[])]};
}
export function computeFinance(value){
 const data=validateFinanceModel(value),scenarios=Object.fromEntries(SCENARIOS.map(id=>[id,calculate(data.scenarios[id],data.startMonth,data.horizonMonths)]));
 const sensitivity=['priceCents','monthlyUnits','variableCostCents','fixedCostsCents'].map(key=>({key,label:INPUTS[key].label,method:'Change only this base-case input by -20%, 0%, +20%; round to the nearest whole input unit. These are deterministic stresses, not assigned probabilities.',cases:[8000,10000,12000].map(bp=>{
  const changed=Math.round(data.scenarios.base[key].value*bp/10000);
  const inputs={...data.scenarios.base,[key]:{...data.scenarios.base[key],value:changed}};
  return {changePercent:(bp-10000)/100,inputValue:changed,summary:calculate(inputs,data.startMonth,data.horizonMonths).summary};
 })}));
 return {calculatorVersion:CALCULATOR_VERSION,scenarios,sensitivity,limitations:LIMITATIONS};
}
// Quoted fields alone do not stop spreadsheet formulas. Neutralize text fields,
// while keeping genuine signed numeric amounts usable for arithmetic.
const csvCell=value=>{let v=String(value??'');if(typeof value==='string'&&/^[\s]*[=+@-]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"';};
export function financeCsv(snapshot){
 const {data,result,version}=snapshot,rows=[['section','version','scenario','month','field','value','unit','period','origin','reference']];
 rows.push(['model',version,'','',data.title,data.currency,'currency','','','Calculator v'+result.calculatorVersion]);
 rows.push(['model',version,'','','startMonth',data.startMonth,'month','','',''],['model',version,'','','horizonMonths',data.horizonMonths,'months','','','']);
 for(const id of SCENARIOS){
  for(const [key,input]of Object.entries(data.scenarios[id]))rows.push(['assumption',version,id,'',key,input.value,INPUTS[key].money?data.currency+' minor units':INPUTS[key].unit,INPUTS[key].period,input.origin,input.note]);
  for(const month of result.scenarios[id].months)for(const [key,value]of Object.entries(month))if(key!=='month')rows.push(['projection',version,id,month.month,key,value,data.currency+' minor units','model month','','']);
  for(const [key,value]of Object.entries(result.scenarios[id].summary))rows.push(['summary',version,id,'',key,value,key.endsWith('Cents')?data.currency+' minor units':key.endsWith('Units')?'units':key.endsWith('Percent')?'percent':'month','model horizon','','']);
 }
 for(const stress of result.sensitivity)for(const c of stress.cases){
  rows.push(['sensitivity_input',version,'base','',stress.key,c.inputValue,INPUTS[stress.key].money?data.currency+' minor units':INPUTS[stress.key].unit,INPUTS[stress.key].period,'deterministic stress',c.changePercent+'% change from base; other inputs fixed']);
  for(const key of ['operatingProfitCents','closingCashCents','fundingGapCents'])rows.push(['sensitivity_result',version,'base','',key,c.summary[key],data.currency+' minor units','model horizon','deterministic stress',stress.key+' '+c.changePercent+'%']);
 }
 for(const limit of result.limitations)rows.push(['limitation',version,'','','',limit,'','','','']);
 return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
