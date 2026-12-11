import test from 'node:test';
import assert from 'node:assert/strict';
import {createClientAddressResolver} from '../server/client-address.mjs';
const request=(headers={},peer='::ffff:172.18.0.2')=>({headers,socket:{remoteAddress:peer}});
test('only the authenticated proxy can supply the visitor address; public forwarding headers are ignored',()=>{
 const token='a'.repeat(64),resolve=createClientAddressResolver({BUSINESS_ENGINE_PROXY_TOKEN:token});
 const fake={'x-forwarded-for':'198.51.100.1','x-businessengine-client-ip':'198.51.100.2'};
 assert.equal(resolve(request(fake)),'172.18.0.2');
 assert.equal(resolve(request({...fake,'x-businessengine-proxy-token':'b'.repeat(64)})),'172.18.0.2');
 assert.equal(resolve(request({...fake,'x-businessengine-proxy-token':'é'.repeat(64)})),'172.18.0.2');
 assert.equal(resolve(request({...fake,'x-businessengine-proxy-token':token})),'198.51.100.2');
 assert.equal(resolve(request({...fake,'x-businessengine-proxy-token':token,'x-businessengine-client-ip':'2001:db8::1'})),'2001:db8::1');
 assert.equal(resolve(request({...fake,'x-businessengine-proxy-token':token,'x-businessengine-client-ip':'198.51.100.1, 127.0.0.1'})),'172.18.0.2');
 assert.equal(createClientAddressResolver()(request({...fake,'x-businessengine-proxy-token':token})),'172.18.0.2');
 assert.throws(()=>createClientAddressResolver({BUSINESS_ENGINE_PROXY_TOKEN:'invalid'}));
});
