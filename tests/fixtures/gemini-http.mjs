import assert from 'node:assert/strict';
import {PMF_RESEARCH_AREAS} from '../../server/live-pmf.mjs';
import {makeDossierPart} from './dossier-content.mjs';

const narrative='The proposed robotic pilot addresses a specific manufacturing workflow with a bounded implementation and measurable acceptance criteria. Financial outcomes remain forecasts until customer interviews and supplier quotations verify the assumptions.';
const innovationKeywords={incremental:'incremental improvement',innovative:'differentiated innovation',disruptive:'disruptive business models',breakthrough:'breakthrough technology',new_category:'new market category'};
const diversityKeywords={concentrated:'one customer problem variants',focused:'related customer niches',broad:'multiple customer segments',wide:'industry value chain opportunities'};
const publicQuery=(industry,region,area,year,innovationLevel,ideaDiversity)=>[`${industry} ${region} ${area} ${year}`,innovationKeywords[innovationLevel],diversityKeywords[ideaDiversity]].filter(Boolean).join(' ');
function assertIdeation(prompt,industry,innovationLevel,ideaDiversity){
  assert.equal(prompt.brief.industry,industry);assert.equal(prompt.brief.innovationLevel,innovationLevel);assert.equal(prompt.brief.ideaDiversity,ideaDiversity);
  assert.equal(prompt.ideation.innovationLevel,innovationLevel);assert.equal(prompt.ideation.ideaDiversity,ideaDiversity);
  for(const field of ['innovationDescription','diversityDescription','generationDirective','evaluationDirective'])assert.ok(typeof prompt.ideation[field]==='string'&&prompt.ideation[field].length>30,`Every model task needs an explicit ${field}`);
}
const makePlan=(concept,sourceIds)=>({
  id:concept.id,name:concept.name,executiveSummary:narrative,problem:narrative,solution:narrative,targetCustomer:'Manufacturing operations managers in Serbia',marketOpportunity:narrative,businessModel:'Direct pilot sales followed by annual maintenance contracts',competition:narrative,technology:'A modular robotic cell with sensors and integration monitoring',goToMarket:narrative,
  implementation:Array.from({length:3},(_,index)=>({milestone:'Measure customer pilot milestone '+index,weeks:index+1,owner:'Engineering lead'})),
  raci:Array.from({length:3},(_,index)=>({activity:'Coordinate implementation task '+index,responsible:'Engineering lead',accountable:'Founder',consulted:'Customer operations manager',informed:'Delivery team'})),
  financials:{initialInvestment:50000,price:2000,variableCostPerUnit:500,monthlyFixedCosts:1000,expectedMonthlyUnits:10,assumptions:['Ten monthly units require actual customer validation.','Unit price must be tested in qualified customer offers.','Supplier costs need written implementation quotations.']},
  risks:Array.from({length:3},(_,index)=>({risk:'Unverified delivery or customer constraint '+index,mitigation:'Run a bounded customer pilot and record measured results.'})),
  validationExperiments:Array.from({length:2},(_,index)=>({hypothesis:'The customer has a costly repetitive workflow '+index,test:'Observe five customer workflows and test a bounded robotic pilot.',successCriterion:'Three customers commit to a qualified pilot discussion.'})),sourceIds,dataGaps:['Actual customer willingness to pay remains unverified.']
});

export function createGeminiHttpMock({apiKey,searchApiKey,industry,region,year,privateValues=[],innovationLevel='standard',ideaDiversity='balanced'}){
  const requests=[],sourceUrls=new Set();
  async function fetchImpl(url,options){
    const body=JSON.parse(options.body);assert.equal(options.redirect,'error');assert.equal(options.signal.aborted,false);
    if(new URL(url).origin==='https://api.tavily.com'){
      assert.equal(new URL(url).pathname,'/search');assert.equal(options.headers.Authorization,'Bearer '+searchApiKey);assert.equal(Object.hasOwn(options.headers,'x-goog-api-key'),false);assert.equal(body.search_depth,'basic');assert.equal(body.auto_parameters,false);
      let area=PMF_RESEARCH_AREAS.findIndex(area=>body.query===publicQuery(industry,region,area,year,innovationLevel,ideaDiversity));
      if(area<0){assert.ok(body.query.startsWith(industry.slice(0,100)+' '+region.slice(0,120)+' '));assert.ok(body.query.includes('market size customers competitors pricing risks'));assert.ok(body.query.endsWith(String(year)));area=requests.filter(item=>item.kind==='search').length;}
      assert.ok(privateValues.every(value=>!options.body.includes(value)));
      const results=[0,1].map(index=>({url:`https://publisher${area%3}.example/research/${area}/${index}`,title:`Public industry source ${area}/${index}`,content:`Source ${area}/${index} describes a manufacturing customer constraint requiring a measured robotic pilot.`,score:0.8}));results.forEach(source=>sourceUrls.add(source.url));requests.push({kind:'search',url,body});
      return new Response(JSON.stringify({query:body.query,results,usage:{credits:1},request_id:'tavily-search-'+requests.length}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    assert.equal(new URL(url).origin,'https://generativelanguage.googleapis.com');assert.match(new URL(url).pathname,/\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(options.headers['x-goog-api-key'],apiKey);assert.equal(Object.hasOwn(options.headers,'Authorization'),false);assert.equal(Object.hasOwn(body,'tools'),false);
    const prompt=JSON.parse(body.contents[0].parts[0].text);let data,kind;
    assert.equal(body.generationConfig.responseFormat.text.mimeType,'APPLICATION_JSON');const properties=body.generationConfig.responseFormat.text.schema.properties;
    const actualPrompt=properties.findings?JSON.parse(prompt.originalInput.find(message=>message.role==='user').content):prompt;
    assertIdeation(actualPrompt,industry,innovationLevel,ideaDiversity);
      if(properties.findings){
        kind='research_json';assert.equal(prompt.citationUriRegistry.length,2);assert.ok(prompt.citationUriRegistry.every(source=>sourceUrls.has(source.url)));
        data={summary:narrative,findings:prompt.citationUriRegistry.map(source=>({claim:'A retrieved source describes a manufacturing customer constraint requiring a measured robotic pilot.',sourceUrls:[source.url]})),gaps:['Customer interviews and current supplier quotations remain necessary.'],queries:prompt.executedQueries};
      }else if(properties.concepts){
        kind='concepts_json';data={concepts:Array.from({length:prompt.brief.planCount??100},(_,index)=>({id:index+1,name:'Integrated robot application '+(index+1),segment:'Manufacturing customer segment '+(index+1),oneLine:'A specific robotic pilot addressing production workflow constraint '+(index+1)}))};
      }else if(properties.plans){
        kind='plans_json';data={plans:prompt.concepts.map(concept=>makePlan(concept,prompt.research.sources.slice(0,2).map(source=>source.id)))};
      }else if(properties.sections){
        kind='dossier_json';data=makeDossierPart(prompt);
      }else if(properties.ratings){
        assert.ok(!['robotics','government'].includes(prompt.agent.id),'Retired roles must never receive a new model request');
        kind='ratings_json';data={ratings:prompt.plans.map(plan=>({ideaId:plan.id,score:80+plan.id%4,reasoning:narrative+' Specialist perspective: '+prompt.agent.id,evidence:['The proposal sets a EUR 50,000 initial investment as an assumption requiring supplier quotations.'],sourceIds:[prompt.research.sources[0].id],next:'Interview qualified buyers and obtain a written implementation quotation.'}))};
      }else assert.fail('Unexpected Gemini output schema');
    const candidate={content:{role:'model',parts:[{text:JSON.stringify(data)}]},finishReason:'STOP'};
    requests.push({kind,url,body,prompt:actualPrompt});
    return new Response(JSON.stringify({candidates:[candidate],usageMetadata:{promptTokenCount:100,candidatesTokenCount:50,totalTokenCount:150},modelVersion:'gemini-3.5-flash-lite-integration',responseId:'gemini-response-'+requests.length}),{status:200,headers:{'Content-Type':'application/json'}});
  }
  return {fetchImpl,requests,sourceUrls};
}

export function createOpenAIHttpMock({apiKey,industry,region,year,innovationLevel='standard',ideaDiversity='balanced'}){
  const requests=[],sourceUrls=new Set();
  async function fetchImpl(url,options){
    assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.headers.Authorization,'Bearer '+apiKey);assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body);assert.equal(body.model,'gpt-6.1-terra');assert.equal(body.store,false);assert.equal(body.text.format.strict,true);
    const prompt=JSON.parse(body.input.find(message=>message.role==='user').content),properties=body.text.format.schema.properties;
    assertIdeation(prompt,industry,innovationLevel,ideaDiversity);
    let data,kind,searchOutput=[];
    if(properties.findings){
      kind='research_json';assert.ok(body.tools.some(tool=>tool.type==='web_search'));
      let area=PMF_RESEARCH_AREAS.indexOf(prompt.area);if(area<0){assert.ok(prompt.plan?.id>=1&&prompt.plan.id<=100);area=8+prompt.plan.id;}
      const sources=[0,1].map(index=>({url:`https://publisher${area%3}.example/research/${area}/${index}`,title:`Public source ${area}/${index}`}));sources.forEach(source=>sourceUrls.add(source.url));
      const query=publicQuery(industry,region,prompt.area,year,innovationLevel,ideaDiversity);
      data={summary:narrative,findings:sources.map(source=>({claim:'A retrieved public source identifies a customer problem requiring further validation.',sourceUrls:[source.url]})),gaps:['Customer interviews and supplier quotations remain unverified.'],queries:[query]};
      searchOutput=[{type:'web_search_call',status:'completed',action:{type:'search',query,sources}}];
    }else if(properties.concepts){
      kind='concepts_json';data={concepts:Array.from({length:prompt.brief.planCount??100},(_,index)=>({id:index+1,name:'Custom industry opportunity '+(index+1),segment:'Customer segment '+(index+1),oneLine:'A concrete offer for a distinct customer problem in the selected industry '+(index+1)}))};
    }else if(properties.plans){
      kind='plans_json';data={plans:prompt.concepts.map(concept=>makePlan(concept,prompt.research.sources.slice(0,2).map(source=>source.id)))};
    }else if(properties.sections){
      kind='dossier_json';data=makeDossierPart(prompt);
    }else if(properties.ratings){
      kind='ratings_json';assert.ok(!['robotics','government'].includes(prompt.agent.id));data={ratings:prompt.plans.map(plan=>({ideaId:plan.id,score:80+plan.id%4,reasoning:narrative+' Perspective: '+prompt.agent.id,evidence:['The supplied proposal contains financial forecasts that need customer validation.'],sourceIds:[prompt.research.sources[0].id],next:'Interview qualified customers before funding a bounded pilot.'}))};
    }else assert.fail('Unexpected OpenAI output schema');
    requests.push({kind,url,body,prompt});
    return new Response(JSON.stringify({id:'openai-response-'+requests.length,model:'gpt-6.1-terra-integration',status:'completed',usage:{input_tokens:100,output_tokens:50,total_tokens:150},output:[...searchOutput,{type:'message',content:[{type:'output_text',text:JSON.stringify(data),annotations:[]}]}]}),{status:200,headers:{'Content-Type':'application/json'}});
  }
  return {fetchImpl,requests,sourceUrls};
}
