import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, dirname} from 'node:path';
import {createApi} from './api.mjs';
import {openSqliteDatabase} from './sqlite.mjs';
import * as engine from './engine.mjs';
import {assets, contentType} from '../scripts/assets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = "window.BUSINESS_ENGINE_API = '/api';\n";
const securityHeaders = {'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'same-origin', 'Cache-Control':'no-store'};

export async function startServer({port = Number(process.env.PORT || 4173), database = process.env.BUSINESS_ENGINE_DB || resolve(root, 'data/business-engine.sqlite'), backgroundInterval = 1000, durations = engine.phaseDurations} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port');
  if (database !== ':memory:') await mkdir(dirname(resolve(database)), {recursive:true});
  const db = openSqliteDatabase(database);
  const api = createApi({db, engine, durations});
  let stopping = false, ticking = false;
  const ticker = setInterval(async () => {
    if (ticking || stopping) return;
    ticking = true;
    try { await api.processDue(); } catch (error) { console.error('Background stage failed:', error.message); }
    finally { ticking = false; }
  }, backgroundInterval);
  ticker.unref();

  const server = createServer(async (incoming, outgoing) => {
    try {
      const actualPort = server.address().port;
      const acceptedHosts = [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`];
      if (!acceptedHosts.includes(incoming.headers.host)) {
        outgoing.writeHead(403, securityHeaders); outgoing.end('Unrecognized local host'); return;
      }
      const url = new URL(incoming.url, `http://${incoming.headers.host}`);
      let response;
      if (url.pathname === '/runtime-config.js') {
        response = new Response(runtime, {headers:{'Content-Type':'text/javascript; charset=utf-8'}});
      } else if (url.pathname.startsWith('/api/')) {
        const chunks = []; let bytes = 0;
        for await (const chunk of incoming) {
          bytes += chunk.length;
          if (bytes > 2 * 1024 * 1024) {
            outgoing.writeHead(413, {...securityHeaders, 'Content-Type':'application/json'});
            outgoing.end(JSON.stringify({error:'Request is too large'})); return;
          }
          chunks.push(chunk);
        }
        const request = new Request(url, {method:incoming.method, headers:incoming.headers,
          ...(!['GET','HEAD'].includes(incoming.method) ? {body:Buffer.concat(chunks)} : {})});
        // Local development is a single-user workspace, available only on loopback.
        // Caller-supplied identity headers are deliberately ignored.
        response = await api.fetch(request, 'local-owner');
      } else {
        const file = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
        if (!['GET','HEAD'].includes(incoming.method)) response = new Response('Method not allowed', {status:405});
        else if (!assets.includes(file)) response = new Response('Not found', {status:404});
        else response = new Response(await readFile(resolve(root, file)), {headers:{'Content-Type':contentType(file)}});
      }
      outgoing.writeHead(response.status, {...Object.fromEntries(response.headers), ...securityHeaders});
      outgoing.end(incoming.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error('Request failed:', error.message);
      if (!outgoing.headersSent) outgoing.writeHead(500, {...securityHeaders, 'Content-Type':'application/json'});
      outgoing.end(JSON.stringify({error:'The server could not complete this request'}));
    }
  });
  await new Promise((resolveReady, reject) => {server.once('error', reject); server.listen(port, '127.0.0.1', resolveReady);});
  return {
    server, db, api, url:`http://127.0.0.1:${server.address().port}`,
    async close() {
      stopping = true; clearInterval(ticker);
      await new Promise(resolveClose => server.close(resolveClose));
      while (ticking) await new Promise(resolveTick => setTimeout(resolveTick, 10));
      db.close();
    }
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const running = await startServer();
  console.log(`BusinessEngine server: ${running.url}`);
  console.log('Persistent local workspace. Agent evaluations are simulated.');
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, async () => {await running.close(); process.exit(0);});
}
