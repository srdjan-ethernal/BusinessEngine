import test from 'node:test';
import assert from 'node:assert/strict';
import {marketingLaunchReadiness as readiness} from '../server/marketing-readiness.mjs';
const input=()=>({model:{profileSupported:true,modelReady:true,candidateMatches:true,catalogueMatches:true,blueprintVersion:2},posts:[{platform:'linkedin',status:'draft',mediaApproved:true,videoApproved:true,content:{videoScript:'A proposed domain AI workflow and agreed pilot criteria. '.repeat(3)},media:[{type:'video',url:'https://cdn.example.org/video.mp4'}]}],domain:{websiteUrl:'https://business.example'},connection:{accounts:[{platform:'linkedin',disabled:false}],verifiedAt:1234},metrics:{requests:0,qualifiedLeads:0}});
test('website review is independent from LinkedIn and video; measurements stay separate from launch permission',()=>{
 const data=input();data.connection=null;data.posts=[];let r=readiness(data);assert.equal(r.canPublishWebsite,true);assert.equal(r.canEnableLinkedIn,false);assert.equal(r.experimentRecorded,false);
 data.metrics.requests=1;r=readiness(data);assert.equal(r.experimentRecorded,true);assert.equal(r.canEnableLinkedIn,false);
});
test('every operating-model gate blocks both publishing paths even with measured demand',()=>{
 for(const key of ['profileSupported','modelReady','candidateMatches','catalogueMatches']){const data=input();data.model[key]=false;data.metrics.requests=10;const r=readiness(data);assert.equal(r.canPublishWebsite,false,key);assert.equal(r.canEnableLinkedIn,false,key);assert.equal(r.experimentRecorded,true);}
});
test('only current approved LinkedIn drafts count for new scheduling',()=>{
 assert.equal(readiness(input()).canEnableLinkedIn,true);
 for(const mutate of [d=>d.posts[0].videoApproved=false,d=>d.posts[0].mediaApproved=false,d=>d.posts[0].media.push(d.posts[0].media[0]),d=>d.posts[0].platform='facebook',d=>d.posts[0].status='uncertain',d=>d.posts[0].content.videoScript='Short',d=>d.connection.accounts[0].disabled=true,d=>d.connection.accounts[0].platform='facebook',d=>d.posts[0].media[0].url='http://cdn.example.org/video.mp4',d=>d.domain={},d=>d.archived=true,d=>d.automationEnabled=true]){const data=input();mutate(data);assert.equal(readiness(data).canEnableLinkedIn,false);}
 const scheduled=input();scheduled.posts[0].status='scheduled';scheduled.automationEnabled=true;const r=readiness(scheduled);assert.equal(r.readyDrafts,0);assert.equal(r.approvedScheduled,1);assert.equal(r.checks.find(c=>c.id==='video').ready,true);
});
test('archived evidence stays readable but grants no launch permission',()=>{
 const data=input();data.archived=true;const r=readiness(data);assert.equal(r.canPublishWebsite,false);assert.equal(r.canEnableLinkedIn,false);assert.equal(r.checks.find(c=>c.id==='active').ready,false);assert.equal(r.model.blueprintVersion,2);
});
