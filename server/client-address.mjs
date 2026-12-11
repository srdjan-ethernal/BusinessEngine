import {isIP} from 'node:net';
import {timingSafeEqual} from 'node:crypto';
const normalize=value=>typeof value==='string'&&isIP(value)?value.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/,'$1'):null;
export function createClientAddressResolver(env={}){
 const secret=env.BUSINESS_ENGINE_PROXY_TOKEN||'';
 if(secret&&!/^[a-f0-9]{64}$/.test(secret))throw new Error('Configure a valid BUSINESS_ENGINE_PROXY_TOKEN.');
 return incoming=>{
  const supplied=incoming.headers['x-businessengine-proxy-token'];
  if(secret&&typeof supplied==='string'&&/^[a-f0-9]{64}$/.test(supplied)&&timingSafeEqual(Buffer.from(secret),Buffer.from(supplied))){
   const address=normalize(incoming.headers['x-businessengine-client-ip']);
   if(address)return address;
  }
  return normalize(incoming.socket.remoteAddress)||'unknown';
 };
}
