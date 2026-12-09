export function registrarMock(){
 const purchases=[];let sandbox=true,unknown=false,changed=false;
 return {purchases,setUnknown:v=>unknown=v,setChanged:v=>changed=v,setSandbox:v=>sandbox=v,
  async connect(){return {account:'test-owner',sandbox};},
  async check(names){return names.map((domain,i)=>({domain,status:i===2?'unknown':i===3?'taken':'available',premium:i===4,priceCents:1000,renewalCents:1200,years:1,currency:'USD'}));},
  async preview(credentials,domain,cost){return {dryRun:true,wouldSucceed:true,domain,cost:changed?cost+100:cost,duration:1,premium:false,available:'available',sufficientFunds:true};},
  async purchase(credentials,domain,cost,id){purchases.push({domain,cost,id});if(unknown)throw new Error('Private registrar key should not leak');return {domain,cost,orderId:123,sandbox};},
  async disableRenewal(){},
  async owned(credentials,domain){return {domain:{domain,autoRenew:0},sandbox};}
 };
}
