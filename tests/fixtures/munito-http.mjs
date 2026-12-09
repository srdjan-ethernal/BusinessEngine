import assert from 'node:assert/strict';
import {createGeminiHttpMock} from './gemini-http.mjs';
import {DEFAULT_MUNITO_MODEL,MUNITO_EU_BASE_URL} from '../../server/munito-client.mjs';

// Reuse the domain fixtures while exercising the actual Munito HTTP contract.
export function createMunitoHttpMock(options){
  const fixture=createGeminiHttpMock(options),transport=[];
  async function fetchImpl(url,request){
    transport.push({url,...request});
    if(url==='https://api.tavily.com/search')return fixture.fetchImpl(url,request);
    assert.equal(url,MUNITO_EU_BASE_URL+'/chat/completions');
    assert.equal(request.headers.Authorization,'Bearer '+options.apiKey);
    assert.equal(request.headers['munito-overflow'],'off');
    assert.equal(request.redirect,'error');
    const body=JSON.parse(request.body);
    assert.equal(body.model,DEFAULT_MUNITO_MODEL);
    assert.equal(body.store,false);assert.equal(body.stream,false);
    assert.equal(body.response_format.type,'json_schema');assert.equal(body.response_format.json_schema.strict,true);
    assert.ok(!Object.hasOwn(body,'tools'));
    const user=body.messages.find(message=>message.role==='user');
    const response=await fixture.fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',{
      ...request,headers:{'x-goog-api-key':options.apiKey},body:JSON.stringify({contents:[{parts:[{text:user.content}]}],generationConfig:{responseFormat:{text:{mimeType:'APPLICATION_JSON',schema:body.response_format.json_schema.schema}}}})
    });
    const value=await response.json();
    return new Response(JSON.stringify({id:'munito-'+fixture.requests.length,model:DEFAULT_MUNITO_MODEL,choices:[{finish_reason:'stop',message:{role:'assistant',content:value.candidates[0].content.parts[0].text}}],usage:{prompt_tokens:100,completion_tokens:50,total_tokens:150}}),{headers:{'Content-Type':'application/json','munito-region':'EUROPE'}});
  }
  return {...fixture,fetchImpl,transport};
}
