import test from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {hashPassword, createBasicAuthorizer, startHetznerServer} from '../server/hetzner.mjs';

const password = 'integration-only-password-2026';
const env = {BUSINESS_ENGINE_AUTH_MODE:'legacy-basic',BUSINESS_ENGINE_USERNAME:'owner', BUSINESS_ENGINE_PASSWORD_HASH:hashPassword(password)};
const authorization = 'Basic '+Buffer.from('owner:'+password).toString('base64');
const record = id => ({id,created:true,activeStep:1,params:{name:'Hosted robotics',industry:'Robotics and automation',capital:150000,roi:18,region:'Serbia',advantages:'Engineering team',linkedin:'',website:'',notes:''}});

function rawCall(running, path, {method='GET', headers={}, body}={}) {
  return new Promise((resolve,reject) => {
    const req=httpRequest(running.url+path,{method,headers},response => {
      const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,text:Buffer.concat(chunks).toString('utf8')}));
    });
    req.once('error',reject);if(body!==undefined)req.write(JSON.stringify(body));req.end();
  });
}

test('production refuses missing credentials and malformed password hashes', async () => {
  await assert.rejects(startHetznerServer({env:{BUSINESS_ENGINE_AUTH_MODE:'legacy-basic'},port:0,database:':memory:'}),/Configure BUSINESS_ENGINE/);
  assert.throws(()=>createBasicAuthorizer('owner','plaintext'),/valid BUSINESS_ENGINE_PASSWORD_HASH/);
  assert.throws(()=>hashPassword('short'),/12–256/);
  await assert.rejects(startHetznerServer({env:{...env,PUBLIC_ORIGIN:'http://business.example.com'},port:0,database:':memory:'}),/HTTPS/);
});

test('private Docker edition protects assets and API and ignores caller identity', async t => {
  const running=await startHetznerServer({env,port:0,database:':memory:'});t.after(()=>running.close());
  for(const path of ['/','/runtime-config.js','/app.js','/api/config']) {
    const denied=await rawCall(running,path);assert.equal(denied.status,401);assert.match(denied.headers['www-authenticate'],/^Basic/);
  }
  assert.equal((await rawCall(running,'/',{headers:{Authorization:'Basic '+Buffer.from('owner:incorrect-password').toString('base64')}})).status,401);
  assert.equal((await rawCall(running,'/healthz')).status,200);
  assert.equal((await rawCall(running,'/healthz',{method:'POST'})).status,401);
  assert.equal((await rawCall(running,'/healthz',{headers:{Host:'untrusted.example'}})).status,403);
  const headers={Authorization:authorization,Origin:running.url,'Content-Type':'application/json','oai-authenticated-user-id':'spoofed-owner','X-Forwarded-User':'spoofed-owner'};
  assert.equal((await rawCall(running,'/',{headers})).status,200);
  assert.equal((await rawCall(running,'/api/businesses',{method:'POST',headers,body:{record:record('hosted-business')}})).status,201);
  const stored=await running.db.prepare('SELECT owner_id FROM businesses WHERE id=?').bind('hosted-business').first();
  assert.equal(stored.owner_id,'hetzner-owner');
});

test('public TLS origin behind Caddy is canonical for host checks and CSRF', async t => {
  const origin='https://business.example.com';
  const running=await startHetznerServer({env:{...env,PUBLIC_ORIGIN:origin},port:0,database:':memory:'});t.after(()=>running.close());
  const headers={Authorization:authorization,Host:'business.example.com',Origin:origin,'Content-Type':'application/json'};
  assert.equal((await rawCall(running,'/api/businesses',{method:'POST',headers,body:{record:record('public-business')}})).status,201);
  assert.equal((await rawCall(running,'/api/businesses',{method:'POST',headers:{...headers,Origin:'https://malicious.example'},body:{record:record('forged-business')}})).status,403);
  assert.equal((await rawCall(running,'/api/workspace',{headers:{Authorization:authorization}})).status,403);
  assert.equal((await rawCall(running,'/api/workspace',{headers:{...headers,Host:'malicious.example','X-Forwarded-Host':'business.example.com'}})).status,403);
  assert.equal((await rawCall(running,'/healthz')).status,200);
  assert.equal((await rawCall(running,'/api/workspace',{headers})).status,200);
});

test('HTTPS on a public IP preserves authentication, canonical host and write origin', async t => {
  const origin='https://5.222.85.53';
  const running=await startHetznerServer({env:{...env,PUBLIC_ORIGIN:origin},port:0,database:':memory:'});t.after(()=>running.close());
  const host={Host:'5.222.85.53'};
  assert.equal((await rawCall(running,'/',{headers:host})).status,401);
  assert.equal((await rawCall(running,'/api/config',{headers:host})).status,401);
  const headers={...host,Authorization:authorization,Origin:origin,'Content-Type':'application/json'};
  assert.equal((await rawCall(running,'/',{headers})).status,200);
  assert.equal((await rawCall(running,'/api/businesses',{method:'POST',headers,body:{record:record('public-ip-business')}})).status,201);
  for(const wrongOrigin of ['http://5.222.85.53','https://5.222.85.54','https://malicious.example']) {
    assert.equal((await rawCall(running,'/api/businesses',{method:'POST',headers:{...headers,Origin:wrongOrigin},body:{record:record('forged-ip-business')}})).status,403);
  }
  assert.equal((await rawCall(running,'/api/workspace',{headers:{...headers,Host:'5.222.85.54','X-Forwarded-Host':'5.222.85.53'}})).status,403);
  assert.equal((await rawCall(running,'/api/workspace',{headers})).status,200);
  assert.equal((await rawCall(running,'/healthz')).status,200);
  assert.equal((await rawCall(running,'/healthz',{headers:host})).status,200);
  assert.equal((await rawCall(running,'/healthz',{headers:{Host:'5.222.85.54'}})).status,403);
});
