import assert from 'node:assert/strict';
import {PMF_RESEARCH_AREAS} from '../../server/live-pmf.mjs';

const narrative='The proposed robotic pilot addresses a specific manufacturing workflow with a bounded implementation and measurable acceptance criteria. Financial outcomes remain forecasts until customer interviews and supplier quotations verify the assumptions.';
const makePlan=(concept,sourceIds)=>({
  id:concept.id,name:concept.name,executiveSummary:narrative,problem:narrative,solution:narrative,targetCustomer:'Manufacturing operations managers in Serbia',marketOpportunity:narrative,businessModel:'Direct pilot sales followed by annual maintenance contracts',competition:narrative,technology:'A modular robotic cell with sensors and integration monitoring',goToMarket:narrative,
  implementation:Array.from({length:3},(_,index)=>({milestone:'Measure customer pilot milestone '+index,weeks:index+1,owner:'Engineering lead'})),
  raci:Array.from({length:3},(_,index)=>({activity:'Coordinate implementation task '+index,responsible:'Engineering lead',accountable:'Founder',consulted:'Customer operations manager',informed:'Delivery team'})),
  financials:{initialInvestment:50000,price:2000,variableCostPerUnit:500,monthlyFixedCosts:1000,expectedMonthlyUnits:10,assumptions:['Ten monthly units require actual customer validation.','Unit price must be tested in qualified customer offers.','Supplier costs need written implementation quotations.']},
  risks:Array.from({length:3},(_,index)=>({risk:'Unverified delivery or customer constraint '+index,mitigation:'Run a bounded customer pilot and record measured results.'})),
  validationExperiments:Array.from({length:2},(_,index)=>({hypothesis:'The customer has a costly repetitive workflow '+index,test:'Observe five customer workflows and test a bounded robotic pilot.',successCriterion:'Three customers commit to a qualified pilot discussion.'})),sourceIds,dataGaps:['Actual customer willingness to pay remains unverified.']
});

export function createGeminiHttpMock({apiKey,searchApiKey,industry,region,year,privateValues=[]}){
  const requests=[],sourceUrls=new Set();
  async function fetchImpl(url,options){
    const body=JSON.parse(options.body);assert.equal(options.redirect,'error');assert.equal(options.signal.aborted,false);
    if(new URL(url).origin==='https://api.tavily.com'){
      assert.equal(new URL(url).pathname,'/search');assert.equal(options.headers.Authorization,'Bearer '+searchApiKey);assert.equal(Object.hasOwn(options.headers,'x-goog-api-key'),false);assert.equal(body.search_depth,'basic');assert.equal(body.auto_parameters,false);
      const area=PMF_RESEARCH_AREAS.findIndex(area=>body.query===`${industry} ${region} ${area} ${year}`);assert.ok(area>=0);assert.ok(privateValues.every(value=>!options.body.includes(value)));
      const results=[0,1].map(index=>({url:`https://publisher${area%3}.example/research/${area}/${index}`,title:`Public industry source ${area}/${index}`,content:`Source ${area}/${index} describes a manufacturing customer constraint requiring a measured robotic pilot.`,score:0.8}));results.forEach(source=>sourceUrls.add(source.url));requests.push({kind:'search',url,body});
      return new Response(JSON.stringify({query:body.query,results,usage:{credits:1},request_id:'tavily-search-'+requests.length}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    assert.equal(new URL(url).origin,'https://generativelanguage.googleapis.com');assert.match(new URL(url).pathname,/\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(options.headers['x-goog-api-key'],apiKey);assert.equal(Object.hasOwn(options.headers,'Authorization'),false);assert.equal(Object.hasOwn(body,'tools'),false);
    const prompt=JSON.parse(body.contents[0].parts[0].text);let data,kind;
    assert.equal(body.generationConfig.responseFormat.text.mimeType,'APPLICATION_JSON');const properties=body.generationConfig.responseFormat.text.schema.properties;
      if(properties.findings){
        kind='research_json';assert.equal(prompt.citationUriRegistry.length,2);assert.ok(prompt.citationUriRegistry.every(source=>sourceUrls.has(source.url)));
        data={summary:narrative,findings:prompt.citationUriRegistry.map(source=>({claim:'A retrieved source describes a manufacturing customer constraint requiring a measured robotic pilot.',sourceUrls:[source.url]})),gaps:['Customer interviews and current supplier quotations remain necessary.'],queries:prompt.executedQueries};
      }else if(properties.concepts){
        kind='concepts_json';data={concepts:Array.from({length:100},(_,index)=>({id:index+1,name:'Integrated robot application '+(index+1),segment:'Manufacturing customer segment '+(index+1),oneLine:'A specific robotic pilot addressing production workflow constraint '+(index+1)}))};
      }else if(properties.plans){
        kind='plans_json';data={plans:prompt.concepts.map(concept=>makePlan(concept,prompt.research.sources.slice(0,2).map(source=>source.id)))};
      }else if(properties.ratings){
        assert.ok(!['robotics','government'].includes(prompt.agent.id),'Retired roles must never receive a new model request');
        kind='ratings_json';data={ratings:prompt.plans.map(plan=>({ideaId:plan.id,score:80+plan.id%4,reasoning:narrative+' Specialist perspective: '+prompt.agent.id,evidence:['The proposal sets a EUR 50,000 initial investment as an assumption requiring supplier quotations.'],sourceIds:[prompt.research.sources[0].id],next:'Interview qualified buyers and obtain a written implementation quotation.'}))};
      }else assert.fail('Unexpected Gemini output schema');
    const candidate={content:{role:'model',parts:[{text:JSON.stringify(data)}]},finishReason:'STOP'};
    requests.push({kind,url,body});
    return new Response(JSON.stringify({candidates:[candidate],usageMetadata:{promptTokenCount:100,candidatesTokenCount:50,totalTokenCount:150},modelVersion:'gemini-3.5-flash-lite-integration',responseId:'gemini-response-'+requests.length}),{status:200,headers:{'Content-Type':'application/json'}});
  }
  return {fetchImpl,requests,sourceUrls};
}
