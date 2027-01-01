export const ONBOARDING_STEPS=[
 {id:'scope',title:'Confirm annual scope and service limits'},
 {id:'access',title:'Confirm customer workspace and access'},
 {id:'data_rights',title:'Review customer data rights and boundaries'},
 {id:'evaluation',title:'Record domain-model evaluation and review'},
 {id:'handover',title:'Document customer handover and support contact'}
];
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
export function onboardingItems(input){
 if(!Array.isArray(input)||input.length!==ONBOARDING_STEPS.length)fail('Include every onboarding step exactly once.');
 const seen=new Set();const items=input.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!['id','status','dueOn','evidence'].includes(k))||!ONBOARDING_STEPS.some(s=>s.id===row.id)||seen.has(row.id))fail('Use the five supported onboarding steps without duplicates.');seen.add(row.id);
  if(!['todo','blocked','done'].includes(row.status)||typeof row.evidence!=='string'||row.evidence.length>1500||typeof row.dueOn!=='string')fail('Enter a valid onboarding status, date and evidence.');
  if(row.dueOn&&(!/^20\d{2}-\d{2}-\d{2}$/.test(row.dueOn)||!Number.isFinite(Date.parse(row.dueOn))||new Date(row.dueOn).toISOString().slice(0,10)!==row.dueOn))fail('Enter a valid onboarding due date.');
  if(row.status!=='todo'&&row.evidence.trim().length<10)fail('Completed or blocked steps need at least 10 characters of evidence or blocker details.');
  return {id:row.id,status:row.status,dueOn:row.dueOn,evidence:row.evidence.trim()};
 });return ONBOARDING_STEPS.map(s=>items.find(r=>r.id===s.id));
}
export function onboardingState(pilot,annualOffer,archived=false){
 const saved=pilot.data.annualOnboarding;
 const items=ONBOARDING_STEPS.map(s=>({...s,...(saved?.items.find(r=>r.id===s.id)||{status:'todo',dueOn:'',evidence:''})}));
 const financialReady=!!annualOffer?.available&&annualOffer.state==='accepted_paid'&&annualOffer.priceMatchesFrozenTier;
 const completedCount=items.filter(r=>r.status==='done').length,blockedCount=items.filter(r=>r.status==='blocked').length,handover=saved?.handover||null;
 const canEdit=!archived&&pilot.status==='closed'&&!!annualOffer?.available;
 return {items,completedCount,blockedCount,handover,savedAt:saved?.savedAt||null,actorId:saved?.actorId||null,financialReady,
  canEdit:canEdit&&!handover,canReopen:canEdit&&!!handover,canHandover:canEdit&&!handover&&financialReady&&completedCount===ONBOARDING_STEPS.length,
  handoverNeedsReview:!!handover&&(!financialReady||handover.quoteId!==annualOffer?.quoteId||handover.totalCents!==annualOffer?.totalCents),
  notice:'Internal owner-recorded onboarding. Evidence references are not fetched. Saving tasks or recording handover creates no account, access grant, deployment, subscription activation, email or payment.'};
}
