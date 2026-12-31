// A read-only summary of saved evidence. Publishing still rechecks the model,
// media and provider accounts when the owner explicitly enables the campaign.
export function marketingLaunchReadiness({model,posts,domain,publishedAt,connection,metrics,archived=false,automationEnabled=false}){
 const destination=!!(publishedAt||domain?.websiteUrl);
 const linkedinConnected=!!connection?.accounts?.some(a=>a.platform==='linkedin'&&!a.disabled);
 const approved=p=>p.platform==='linkedin'&&p.mediaApproved===true&&p.videoApproved===true&&p.media?.length===1&&p.media[0].type==='video'&&/^https:\/\//i.test(p.media[0].url||'')&&String(p.content?.videoScript||'').length>=80;
 const editable=posts.filter(p=>['draft','failed','cancelled'].includes(p.status));
 const readyDrafts=editable.filter(approved).length;
 const approvedScheduled=posts.filter(p=>p.status==='scheduled'&&approved(p)).length;
 const measured=metrics.requests>0||metrics.qualifiedLeads>0||posts.some(p=>p.status==='published');
 const checks=[
  {id:'active',ready:!archived,title:'Active project',description:archived?'Restore this project before launching. Saved evidence remains available.':'This project is active.',target:'project'},
  {id:'model',ready:model.modelReady,title:'Proprietary AI evidence',description:model.modelReady?'The owner has attested the model, data rights and evaluation evidence. FORGE has not independently verified these claims.':'Register evaluated or deployed model evidence, rights and evaluations, then attest ownership.',target:'forge'},
  {id:'catalogue',ready:model.profileSupported&&model.candidateMatches&&model.catalogueMatches,title:'Reviewed offer and prices',description:model.profileSupported&&model.candidateMatches&&model.catalogueMatches?'This candidate matches the saved operating model, paid pilot and three annual tiers.':'Align this candidate and catalogue with the latest operating model: one paid pilot and three annual tiers.',target:'forge'},
  {id:'destination',ready:destination,title:'Website destination',description:destination?'A published site or an existing website is saved. Existing-site form installation must still be checked.':'Review and publish the website draft, or save your existing website.',target:'website'},
  {id:'linkedin',ready:linkedinConnected,title:'LinkedIn connection',description:linkedinConnected?'A usable LinkedIn account is in the saved connection list. Accounts are checked again when scheduling.':'Connect Postiz and refresh connections until an available LinkedIn account is listed.',target:'connections'},
  {id:'video',ready:readyDrafts+approvedScheduled>0,title:'Approved explainer video',description:readyDrafts+' ready draft(s), '+approvedScheduled+' approved scheduled post(s). '+(automationEnabled?'Automation is already enabled; scheduled posts are shown in the calendar.':'Review the script and video before approving each post.'),target:'posts'},
  {id:'measurement',ready:measured,title:'Recorded experiment',description:measured?'Recorded page requests, a qualified enquiry or a confirmed publication are saved. These are not proof of revenue or product-market fit.':'Record real form views, a qualified enquiry or a confirmed LinkedIn publication before finalizing Marketing.',target:'results'}
 ];
 const operatingApproved=model.profileSupported&&model.modelReady&&model.candidateMatches&&model.catalogueMatches;
 return {checks,model,readyDrafts,approvedScheduled,archived,automationEnabled,canPublishWebsite:!archived&&operatingApproved,canEnableLinkedIn:!archived&&!automationEnabled&&operatingApproved&&destination&&linkedinConnected&&readyDrafts>0,experimentRecorded:measured,connectionVerifiedAt:connection?.verifiedAt||null};
}
