import {INPUTS} from '../../server/finance-model.mjs';
export function financialModel(){
 const base={priceCents:10000,variableCostCents:4000,monthlyUnits:10,fixedCostsCents:20000,capexCents:50000,initialCashCents:100000,collectionDelayMonths:1};
 const scenarios={};for(const id of ['base','downside','upside'])scenarios[id]=Object.fromEntries(Object.keys(INPUTS).map(key=>[key,{value:key==='monthlyUnits'?({base:10,downside:5,upside:20}[id]):base[key],origin:'founder_input',note:'Synthetic test assumption; not an actual business result.'}]));
 return {title:'Synthetic robot pilot model',currency:'EUR',startMonth:'2026-12',horizonMonths:3,thesisId:null,candidateId:null,scenarios};
}
