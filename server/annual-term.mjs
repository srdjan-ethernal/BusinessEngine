export function annualTermState(pilot,annualOffer,archived=false,today=''){
 const term=pilot.data.annualTerm||null,handover=pilot.data.annualOnboarding?.handover||null;
 return {term,handover,canEdit:!archived&&pilot.status==='closed'&&!!handover&&!!annualOffer?.available&&annualOffer.quoteStatus==='accepted',
  financialNeedsReview:!!handover&&(!annualOffer?.available||annualOffer.state!=='accepted_paid'||!annualOffer.priceMatchesFrozenTier),
  quoteChanged:!!term&&term.quoteId!==annualOffer?.quoteId,
  periodState:!term?'dates_not_recorded':today<term.startsOn?'before_recorded_period':today>term.endsOn?'recorded_period_ended':'within_recorded_period',
  notice:'Owner-recorded annual agreement dates and renewal discussions. Dates do not establish service activation, auto-renewal, revenue or payment. A recorded non-renewal decision does not terminate service or send a cancellation notice.'};
}
