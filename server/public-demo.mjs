import {readFile} from 'node:fs/promises';
import {contentType,assetHeaders,publicDownloads} from '../scripts/assets.mjs';

// Only the browser simulation is public here. Paths are never forwarded to
// account/project APIs, and the runtime never contains a company identity.
const demoAssets=new Set([
  'renewal-offers.js','annual-term.js','customer-success.js','annual-onboarding.js','forge-annual.js','pilot-assessment.js','pilot-dossier.js',
  ...publicDownloads,
  'forge-workspace.js','forge-workspace.css','project-finance.js','project-finance.css','market-experiments.js','market-experiments.css','my-work.js','my-work.css','decision-log.js','crm-workspace.js','crm-workspace.css','knowledge-review.js','project-knowledge.js','project-knowledge.css','comparative-pilots.js','comparative-pilots.css','project-operations.js','project-operations.css','project-insights.js','project-insights.css','index.html','styles.css','business.css','navigation.css','evaluations.css','ai-logs.css',
  'agents.js','business-data.js','business.js','evaluations.js','ai-logs.js','app.js',
  'sales-workspace.js','sales-workspace.css','marketing-workspace.js','marketing-dashboard.js','marketing-workspace.css',
  'domain-workspace.js','starting-workspace.js','project-pitches.js','project-pitches.css',
  'server-client.js','saas.css','marketing.html','investment.html','project-pages.css'
]);
const runtime="window.BUSINESS_ENGINE_API = null;\nwindow.BUSINESS_ENGINE_TENANT = null;\nwindow.BUSINESS_ENGINE_DEMO = true;\n";
const banner='<aside class="public-demo-banner" aria-label="Public demo"><div><strong>Public demo · No account needed</strong><span>Sample businesses and simulated results. Changes stay in this browser.</span></div><nav aria-label="Demo navigation"><a href="/">Back to product</a><a href="/login">Log in</a></nav></aside>';

export async function publicDemoFetch(url,method){
  if(url.pathname!=='/demo'&&!url.pathname.startsWith('/demo/'))return null;
  if(!['GET','HEAD'].includes(method))return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
  if(url.pathname==='/demo')return new Response(null,{status:308,headers:{Location:'/demo/'+url.search}});
  let name;try{name=decodeURIComponent(url.pathname.slice('/demo/'.length))||'index.html';}catch{return new Response('Invalid demo asset',{status:400});}
  if(name==='runtime-config.js')return new Response(runtime,{headers:{'Content-Type':contentType(name)}});
  if(name==='tenant-client.js')return new Response('// The public demo does not load a company session.\n',{headers:{'Content-Type':contentType(name)}});
  if(!demoAssets.has(name))return new Response('Demo asset not found',{status:404});
  let body=await readFile(new URL('../'+name,import.meta.url));
  if(name==='index.html')body=body.toString('utf8').replace('<title>Business Engine · FORGE</title>','<title>BusinessEngine · Interactive demo</title>').replace('<main id="app"',banner+'<main id="app"');
  return new Response(body,{headers:{...assetHeaders(name),'Content-Length':String(Buffer.byteLength(body))}});
}
