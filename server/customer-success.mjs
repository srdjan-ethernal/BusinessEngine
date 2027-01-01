export const CUSTOMER_HEALTH=['healthy','at_risk','blocked'];
export function customerSuccessState(pilot,annualOffer,archived=false){
 const saved=pilot.data.customerSuccess||null,handover=pilot.data.annualOnboarding?.handover||null;
 return {saved,handover,canEdit:!archived&&pilot.status==='closed'&&!!handover&&!!annualOffer?.available,
  financialNeedsReview:!!handover&&(!annualOffer?.available||annualOffer.state!=='accepted_paid'||!annualOffer.priceMatchesFrozenTier),
  notice:'Customer success reviews are internal owner-recorded observations. They do not verify customer outcomes, send messages, change contracts, renew a subscription or move money. Evidence references are saved as text and are not fetched.'};
}
