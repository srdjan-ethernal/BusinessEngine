import {createMyWork} from './my-work.mjs';
import {createForgeService} from './forge-service.mjs';
import {createProjectFinance} from './project-finance.mjs';
import {createCrmService} from './crm-service.mjs';
import {createProjectKnowledge} from './project-knowledge.mjs';
import {createComparativePilots} from './comparative-pilots.mjs';
import {createProjectOperations} from './project-operations.mjs';
import {createProjectInsights} from './project-insights.mjs';
import {createWebsiteResearch} from './website-context.mjs';
import {createSaasAuth} from './saas-auth.mjs';
import {publicDemoFetch} from './public-demo.mjs';
import {createServer} from 'node:http';
import {createClientAddressResolver} from './client-address.mjs';
import {readFile, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, dirname} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createApi} from './api.mjs';
import {openSqliteDatabase} from './sqlite.mjs';
import * as simulation from './engine.mjs';
import {createMarketingService} from './marketing-service.mjs';
import {createStartingInputs} from './starting-inputs.mjs';
import {createSalesEmail} from './sales-email.mjs';
import {createSalesAutomation} from './sales-automation.mjs';
import {createSalesService} from './sales-service.mjs';
import {createProjectPitches} from './project-pitches.mjs';
import {loadMarketingKey} from './marketing-key.mjs';
import {createRuntimeEngine} from './live-runtime.mjs';
import {assets, assetHeaders, publicDownloads} from '../scripts/assets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = "window.BUSINESS_ENGINE_API = '/api';\n";
const securityHeaders = {'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'same-origin', 'Cache-Control':'no-store'};

export async function startServer({port = Number(process.env.PORT || 4173), database = process.env.BUSINESS_ENGINE_DB || resolve(root, 'data/business-engine.sqlite'), backgroundInterval = 1000, durations = simulation.phaseDurations, host = '127.0.0.1', publicOrigin = null, authorize = null, multiTenant=false,legacyOwner='local-owner',healthcheck = false, runtimeEnv = process.env, stageEngine = null,marketingClient = null,registrarClient = null,emailClient=null,websiteResearch:injectedWebsiteResearch} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port');
  let canonical = null;
  if (publicOrigin) {
    canonical = new URL(publicOrigin);
    if (!['http:', 'https:'].includes(canonical.protocol) || canonical.username || canonical.password || canonical.pathname !== '/' || canonical.search || canonical.hash) throw new Error('PUBLIC_ORIGIN must be an HTTP or HTTPS origin without a path');
  }
  if (authorize !== null && typeof authorize !== 'function') throw new Error('Invalid request authorizer');
  if (database !== ':memory:') await mkdir(dirname(resolve(database)), {recursive:true});
  const addressOf=createClientAddressResolver(runtimeEnv);
  const db = openSqliteDatabase(database);
  let saas=null;
  if(multiTenant){
    try{
      const needsInitialPassword=!await db.prepare('SELECT id FROM users LIMIT 1').first();
      const initialPassword=needsInitialPassword&&runtimeEnv.BUSINESS_ENGINE_INITIAL_PASSWORD_FILE?(await readFile(runtimeEnv.BUSINESS_ENGINE_INITIAL_PASSWORD_FILE,'utf8')).replace(/\r?\n$/,''):runtimeEnv.BUSINESS_ENGINE_INITIAL_PASSWORD;
      saas=await createSaasAuth({db,legacyOwner,initialPassword,onCompanySuspended:async companyId=>{
        const projects=(await db.prepare('SELECT id FROM businesses WHERE owner_id=?').bind(companyId).all()).results;
        for(const project of projects){pitches.cancelDeleted(companyId,project.id);salesAutomation.cancelDeleted(companyId,project.id);salesEmail.cancelDeleted(companyId,project.id);crm.cancelDeleted(companyId,project.id);await engine.cancel?.(companyId,project.id,{staleOnly:true,unfinishedOnly:true});}
      }});
    }catch(error){db.close();throw error;}
  }
  const websiteResearch=injectedWebsiteResearch??(stageEngine?null:createWebsiteResearch({db}));
  const knowledge=createProjectKnowledge({db});const forge=createForgeService({db});
  const engine = stageEngine || createRuntimeEngine({db,env:runtimeEnv,simulation,websiteResearch,knowledge,forgePolicy:true,forge});
  const connectorKey=await loadMarketingKey(database);
  const crm=createCrmService({db,key:connectorKey,configuration:()=>engine.pitchConfiguration?.(),knowledge,websiteResearch,env:runtimeEnv});
  const marketing=createMarketingService({db,key:connectorKey,env:runtimeEnv,forgePolicy:true,...(marketingClient?{client:marketingClient}:{}),...(registrarClient?{registrarClient}:{})});
  const pitches=createProjectPitches({db,knowledge,websiteResearch,configuration:()=>engine.pitchConfiguration?.(),env:runtimeEnv});
  const salesAutomation=createSalesAutomation({db,knowledge,websiteResearch,forgePolicy:true,configuration:()=>engine.pitchConfiguration?.(),env:runtimeEnv});
  const salesEmail=createSalesEmail({db,env:runtimeEnv,forgePolicy:true,...(emailClient?{client:emailClient}:{})});
  const api = createApi({db, engine,knowledge,crm,forge,finance:createProjectFinance({db}),myWork:createMyWork({db}),pilots:createComparativePilots({db}), insights:createProjectInsights({db,knowledge}),operations:createProjectOperations({db,engine,marketing,email:salesEmail}), marketing,pitches,sales:createSalesService({db,automation:salesAutomation,delivery:salesEmail}),startingInputs:createStartingInputs({db}), durations});
  let stopping = false, ticking = false;
  const ticker = setInterval(async () => {
    if (ticking || stopping) return;
    ticking = true;
    try { await api.processDue(undefined,{dispatchLive:true}); await marketing.processDue(); await pitches.processDue(); await salesAutomation.processDue(); await salesEmail.processDue();await crm.processDue(); } catch (error) { console.error('Background stage failed:', error.message); }
    finally { ticking = false; }
  }, backgroundInterval);
  ticker.unref();
  async function stopBackground(){
    stopping=true;clearInterval(ticker);
    // Let an already-entered scheduler finish dispatching before aborting the
    // engine. Otherwise it could launch work just after close() saw no tasks.
    while(ticking)await new Promise(resolveTick=>setTimeout(resolveTick,10));
    await crm.close();
    await marketing.close();
    await pitches.close();
    await salesAutomation.close();
    await salesEmail.close();
    await engine.close?.();
    await api.drainBackground();
  }

  const server = createServer(async (incoming, outgoing) => {
    try {
      const actualPort = server.address().port;
      const loopbackHosts = [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`];
      const acceptedHosts = canonical ? [canonical.host] : loopbackHosts;
      const healthRequest = healthcheck && incoming.url === '/healthz' && ['GET','HEAD'].includes(incoming.method);
      if (!(healthRequest ? [...acceptedHosts, ...loopbackHosts] : acceptedHosts).includes(incoming.headers.host)) {
        outgoing.writeHead(403, securityHeaders); outgoing.end('Unrecognized local host'); return;
      }
      if (!incoming.url.startsWith('/') || incoming.url.startsWith('//')) {
        outgoing.writeHead(400, securityHeaders); outgoing.end('Invalid request target'); return;
      }
      // Use the configured public origin, never untrusted forwarded headers, when
      // constructing API URLs. This keeps same-origin writes valid behind TLS.
      const url = new URL(incoming.url, canonical?.origin || `http://${incoming.headers.host}`);
      if (healthRequest) {
        outgoing.writeHead(200, {...securityHeaders, 'Content-Type':'text/plain; charset=utf-8'});
        outgoing.end(incoming.method === 'HEAD' ? undefined : 'ok\n'); return;
      }
      const publicSite=url.pathname.startsWith('/sites/'),publicEmail=url.pathname.startsWith('/sales-email/');
      const productHome=Boolean(saas)&&url.pathname==='/';
      const publicProduct=productHome||['/marketing.html','/investment.html','/project-pages.css'].includes(url.pathname)||publicDownloads.some(name=>url.pathname==='/'+name);
      let ownerId = 'local-owner';
      let identity=null;
      const reply=async response=>{outgoing.writeHead(response.status,{...Object.fromEntries(response.headers),...securityHeaders});outgoing.end(incoming.method==='HEAD'?undefined:Buffer.from(await response.arrayBuffer()));};
      const demoResponse=await publicDemoFetch(url,incoming.method);
      if(demoResponse){await reply(demoResponse);return;}
      if(saas&&!publicSite&&!publicEmail&&!publicProduct){
        identity=await saas.current(new Request(url,{headers:incoming.headers}));
        const accountRoute=/^\/api\/(?:admin(?:\/|$)|auth(?:\/|$)|company(?:\/|$)|companies$)/.test(url.pathname);
        const adminPage=['/admin','/admin.html','/admin.js','/admin.css'].includes(url.pathname);
        if(identity&&adminPage&&!identity.is_platform_admin){await reply(new Response('Platform administrator access is required.',{status:403}));return;}
        if(identity&&!identity.company_active&&!url.pathname.startsWith('/api/admin/')&&!url.pathname.startsWith('/api/auth/')&&!['/admin','/admin.html','/admin.js','/admin.css','/runtime-config.js','/tenant-client.js','/saas.css'].includes(url.pathname)){
          await reply(url.pathname.startsWith('/api/')?Response.json({error:'This company is inactive. Reactivate it from administration before using its workspace.'},{status:403}):new Response(null,{status:302,headers:{Location:'/admin'}}));return;
        }
        const scope=identity?identity.company_id+'/'+identity.user_id:null;
        const authRoute=url.pathname.startsWith('/api/auth/');
        if(identity&&url.pathname.startsWith('/api/')&&!authRoute){
          const expected=incoming.headers['x-businessengine-scope'];
          if((expected&&expected!==scope)||(!['GET','HEAD'].includes(incoming.method)&&expected!==scope)){
            await reply(Response.json({error:'Your active company or account changed. Reload this page before continuing.',code:'workspace_changed'},{status:409}));return;
          }
        }
        if(accountRoute){
          const chunks=[];let size=0;for await(const chunk of incoming){size+=chunk.length;if(size>16000){await reply(Response.json({error:'Account request is too large.'},{status:413}));return;}chunks.push(chunk);}
          await reply(await saas.handle(new Request(url,{method:incoming.method,headers:incoming.headers,...(!['GET','HEAD'].includes(incoming.method)?{body:Buffer.concat(chunks)}:{})}),identity,{address:addressOf(incoming)}));return;
        }
        const loginAsset=['/login','/login.html','/login.js','/saas.css'].includes(url.pathname);
        if(!identity&&!loginAsset){
          await reply(url.pathname.startsWith('/api/')?Response.json({error:'Sign in to open your company workspace.'},{status:401}):new Response(null,{status:302,headers:{Location:'/login'}}));return;
        }
        if(identity)ownerId=identity.company_id;
      }
      if (!saas&&authorize&&!publicSite&&!publicEmail&&!publicProduct) {
        const authorization = await authorize(new Request(url, {method:incoming.method, headers:incoming.headers}));
        if (authorization instanceof Response) {
          outgoing.writeHead(authorization.status, {...Object.fromEntries(authorization.headers), ...securityHeaders});
          outgoing.end(incoming.method === 'HEAD' ? undefined : Buffer.from(await authorization.arrayBuffer())); return;
        }
        if (typeof authorization !== 'string' || !authorization) throw new Error('The request authorizer did not return an identity');
        ownerId = authorization;
      }
      let response;
      if(publicEmail){
        const chunks=[];let size=0;for await(const chunk of incoming){size+=chunk.length;if(size>128000){outgoing.writeHead(413,securityHeaders);outgoing.end('Request too large');return;}chunks.push(chunk);}
        response=await salesEmail.publicFetch(new Request(url,{method:incoming.method,headers:incoming.headers,...(!['GET','HEAD'].includes(incoming.method)?{body:Buffer.concat(chunks)}:{})}));
      } else if(publicSite){
        const chunks=[];let size=0;for await(const chunk of incoming){size+=chunk.length;if(size>12000){outgoing.writeHead(413,securityHeaders);outgoing.end('Request too large');return;}chunks.push(chunk);}
        response=await marketing.publicFetch(new Request(url,{method:incoming.method,headers:incoming.headers,...(!['GET','HEAD'].includes(incoming.method)?{body:Buffer.concat(chunks)}:{})}),{address:addressOf(incoming)});
      } else if (url.pathname === '/runtime-config.js') {
        response = new Response(runtime+(identity?'window.BUSINESS_ENGINE_TENANT = '+JSON.stringify(await saas.profile(identity))+';\n':''), {headers:{'Content-Type':'text/javascript; charset=utf-8'}});
      } else if (url.pathname.startsWith('/api/')) {
        const chunks = []; let bytes = 0;
        for await (const chunk of incoming) {
          bytes += chunk.length;
          if (bytes > (/^\/api\/businesses\/[^/]+\/crm\/materials\/upload$/.test(url.pathname)?20:/^\/api\/businesses\/[^/]+\/starting-documents$/.test(url.pathname)?8:2) * 1024 * 1024) {
            outgoing.writeHead(413, {...securityHeaders, 'Content-Type':'application/json'});
            outgoing.end(JSON.stringify({error:'Request is too large'})); return;
          }
          chunks.push(chunk);
        }
        const request = new Request(url, {method:incoming.method, headers:incoming.headers,
          ...(!['GET','HEAD'].includes(incoming.method) ? {body:Buffer.concat(chunks)} : {})});
        // Identity comes from the host's authorizer, never from client JSON or
        // caller-supplied platform/forwarded identity headers.
        response = await api.fetch(request, ownerId, identity?.user_id);
      } else {
        const file = productHome?'marketing.html':url.pathname==='/'||url.pathname==='/app'?'index.html':url.pathname==='/login'?'login.html':url.pathname==='/company'?'company.html':url.pathname==='/admin'?'admin.html':decodeURIComponent(url.pathname.slice(1));
        if (!['GET','HEAD'].includes(incoming.method)) response = new Response('Method not allowed', {status:405});
        else if(url.pathname==='/app/')response=new Response(null,{status:308,headers:{Location:'/app'}});
        else if (!assets.includes(file)) response = new Response('Not found', {status:404});
        else {const body=await readFile(resolve(root,file));response = new Response(body, {headers:{...assetHeaders(file),'Content-Length':String(body.byteLength)}});}
      }
      outgoing.writeHead(response.status, {...Object.fromEntries(response.headers), ...securityHeaders,...(identity?{'X-BusinessEngine-Scope':identity.company_id+'/'+identity.user_id}:{})});
      if(incoming.method!=='HEAD'&&url.pathname.replace(/\/$/,'')==='/api/ai-logs/export'&&response.ok&&response.body){
        // Preserve the export's bounded database reads and network backpressure
        // instead of buffering every request/response payload in server memory.
        await pipeline(Readable.fromWeb(response.body),outgoing);return;
      }
      outgoing.end(incoming.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error('Request failed:', error.message);
      if(outgoing.headersSent){outgoing.destroy();return;}
      if (!outgoing.headersSent) outgoing.writeHead(500, {...securityHeaders, 'Content-Type':'application/json'});
      outgoing.end(JSON.stringify({error:'The server could not complete this request'}));
    }
  });
  try {
    await new Promise((resolveReady, reject) => {server.once('error', reject); server.listen(port, host, resolveReady);});
  } catch (error) {await stopBackground();db.close();throw error;}
  return {
    server, db, api, marketing,forge,crm,pitches,salesAutomation,salesEmail, url:`http://127.0.0.1:${server.address().port}`,
    async close() {
      stopping = true; clearInterval(ticker);
      await new Promise(resolveClose => server.close(resolveClose));
      await stopBackground();
      db.close();
    }
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const running = await startServer({multiTenant:true});
  console.log(`BusinessEngine server: ${running.url}`);
  console.log('Persistent workspace. Provider readiness is shown in the application.');
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, async () => {await running.close(); process.exit(0);});
}
