import {createHash, randomBytes, scrypt, scryptSync, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {startServer} from './local.mjs';

const derive = promisify(scrypt);
const hashPattern = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/i;
const validUsername = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(value);
const equal = (left, right) => left.length === right.length && timingSafeEqual(left, right);

export function hashPassword(password) {
  if (typeof password !== 'string' || Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 256 || /[\r\n\0]/.test(password)) throw new Error('Password must contain 12–256 UTF-8 bytes without line breaks');
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function createBasicAuthorizer(username, passwordHash) {
  if (!validUsername(username) || typeof passwordHash !== 'string' || !hashPattern.test(passwordHash)) throw new Error('Configure BUSINESS_ENGINE_USERNAME and a valid BUSINESS_ENGINE_PASSWORD_HASH before starting');
  const [, saltHex, keyHex] = passwordHash.match(hashPattern);
  const salt = Buffer.from(saltHex, 'hex'), expected = Buffer.from(keyHex, 'hex');
  const expectedUsername = Buffer.from(username);
  let verifiedHeader = null;
  const reject = () => new Response('Authentication required\n', {status:401, headers:{'Content-Type':'text/plain; charset=utf-8', 'WWW-Authenticate':'Basic realm="BusinessEngine", charset="UTF-8"'}});
  return async request => {
    const header = request.headers.get('authorization') || '';
    if (header.length > 1024 || !/^Basic [A-Za-z0-9+/]+={0,2}$/i.test(header)) return reject();
    const digest = createHash('sha256').update(header).digest();
    // Cache only the digest of a successfully checked header; never cache a
    // plaintext password. Browser asset requests then avoid repeated scrypt work.
    if (verifiedHeader && equal(digest, verifiedHeader)) return 'hetzner-owner';
    const credentials = Buffer.from(header.slice(6), 'base64');
    const separator = credentials.indexOf(58);
    if (separator < 1 || separator > 64) return reject();
    const password = credentials.subarray(separator + 1);
    if (password.length < 12 || password.length > 256 || !equal(credentials.subarray(0, separator), expectedUsername)) return reject();
    const actual = await derive(password, salt, expected.length);
    if (!equal(actual, expected)) return reject();
    verifiedHeader = digest;
    return 'hetzner-owner';
  };
}

export async function startHetznerServer({env = process.env, ...options} = {}) {
  const legacy=env.BUSINESS_ENGINE_AUTH_MODE==='legacy-basic';
  const authorize = legacy?createBasicAuthorizer(env.BUSINESS_ENGINE_USERNAME, env.BUSINESS_ENGINE_PASSWORD_HASH):null;
  const publicOrigin = env.PUBLIC_ORIGIN || null;
  if (publicOrigin && new URL(publicOrigin).protocol !== 'https:') throw new Error('PUBLIC_ORIGIN must use HTTPS');
  return startServer({port:Number(env.PORT || 4173), database:env.BUSINESS_ENGINE_DB || '/data/business-engine.sqlite', host:'0.0.0.0', publicOrigin, healthcheck:true, runtimeEnv:env, ...options, authorize,multiTenant:!legacy,legacyOwner:'hetzner-owner'});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--hash-password') {
    const chunks = []; let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 258) throw new Error('Password input is too long');
      chunks.push(chunk);
    }
    console.log(hashPassword(Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '')));
  } else {
    const running = await startHetznerServer();
    console.log('BusinessEngine authenticated server is ready on port '+running.server.address().port);
    console.log('Persistent SQLite workspace. Provider readiness is available in the application.');
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, async () => {await running.close();process.exit(0);});
  }
}
