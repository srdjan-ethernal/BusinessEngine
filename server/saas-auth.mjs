import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {createPlatformAdmin} from './platform-admin.mjs';

const derive=promisify(scrypt),cookieName='businessengine_session',lifetime=7*24*60*60*1000;
const digest=value=>createHash('sha256').update(value).digest('hex');
const normalizeEmail=value=>typeof value==='string'?value.trim().toLowerCase():'';
const validEmail=value=>value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
const failure=(status,message)=>{const error=new Error(message);error.status=status;throw error;};
const text=(value,max,label)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max)failure(400,'Enter a valid '+label+'.');return value.trim();};

export async function hashUserPassword(password){
  if(typeof password!=='string'||Buffer.byteLength(password)<5||Buffer.byteLength(password)>256||/[\r\n\0]/.test(password))failure(400,'Password must contain 5–256 bytes without line breaks.');
  const salt=randomBytes(16).toString('hex'),key=await derive(password,salt,64);
  return 'scrypt$'+salt+'$'+key.toString('hex');
}
async function verify(password,hash){
  const match=/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(hash||'');
  if(!match||typeof password!=='string'||Buffer.byteLength(password)>256)return false;
  return timingSafeEqual(await derive(password,match[1],64),Buffer.from(match[2],'hex'));
}

// Existing owner_id columns become company IDs. Reusing the installed workspace
// ID preserves every project, checkpoint, PDF, public form and integration key.
export async function createSaasAuth({db,legacyOwner='hetzner-owner',initialPassword,now=Date.now,onCompanySuspended}={}){
  const statement=(sql,...values)=>db.prepare(sql).bind(...values),first=(sql,...values)=>statement(sql,...values).first();
  const rows=async(sql,...values)=>(await statement(sql,...values).all()).results;
  const timestamp=now();
  await statement('INSERT OR IGNORE INTO companies(id,name,created_at) VALUES (?,?,?)',legacyOwner,'Ethernal',timestamp).run();
  await statement("INSERT OR IGNORE INTO companies(id,name,created_at) SELECT DISTINCT owner_id,'Imported workspace',? FROM businesses",timestamp).run();
  if(!await first('SELECT id FROM users LIMIT 1')){
    if(!initialPassword)throw new Error('Configure BUSINESS_ENGINE_INITIAL_PASSWORD or its private file for the first SaaS startup.');
    const id=randomUUID(),passwordHash=await hashUserPassword(initialPassword);
    await db.batch([
      statement('INSERT OR IGNORE INTO users(id,email,name,password_hash,is_platform_admin,active,created_at) VALUES (?,?,?,?,1,1,?)',id,'srdjan@ethernal.tech','Srdjan',passwordHash,timestamp),
      statement("INSERT OR IGNORE INTO company_memberships(company_id,user_id,role,created_at) SELECT ?,id,'owner',? FROM users WHERE email=?",legacyOwner,timestamp,'srdjan@ethernal.tech')
    ]);
  }
  const dummyHash=await hashUserPassword(randomBytes(24).toString('hex'));
  const cookie=(request,token,maxAge=lifetime/1000)=>cookieName+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(new URL(request.url).protocol==='https:'?'; Secure':'');
  async function current(request){
    const token=(request.headers.get('cookie')||'').split(';').map(value=>value.trim()).find(value=>value.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if(!/^[a-f0-9]{64}$/.test(token||''))return null;
    const row=await first(`SELECT s.token_hash,s.company_id,s.expires_at,u.id AS user_id,u.email,u.name,u.is_platform_admin,m.role,c.name AS company_name,c.active AS company_active FROM user_sessions s JOIN users u ON u.id=s.user_id AND u.active=1 JOIN company_memberships m ON m.user_id=s.user_id AND m.company_id=s.company_id JOIN companies c ON c.id=s.company_id AND (c.active=1 OR u.is_platform_admin=1) WHERE s.token_hash=? AND s.expires_at>?`,digest(token),now());
    return row||null;
  }
  async function profile(identity){
    return {user:{id:identity.user_id,email:identity.email,name:identity.name,isPlatformAdmin:Boolean(identity.is_platform_admin)},company:{id:identity.company_id,name:identity.company_name,active:Boolean(identity.company_active),role:identity.role},companies:await rows('SELECT c.id,c.name,c.active,m.role FROM company_memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=? AND (c.active=1 OR ?=1) ORDER BY c.name,c.id',identity.user_id,identity.is_platform_admin)};
  }
  async function newSession(userId,companyId,request,oldHash){
    const token=randomBytes(32).toString('hex'),time=now();
    await db.batch([
      statement('DELETE FROM user_sessions WHERE expires_at<=? OR token_hash=?',time,oldHash||''),
      statement('INSERT INTO user_sessions(token_hash,user_id,company_id,created_at,expires_at) VALUES (?,?,?,?,?)',digest(token),userId,companyId,time,time+lifetime)
    ]);
    return cookie(request,token);
  }
  async function input(request){
    if(request.headers.get('origin')!==new URL(request.url).origin)failure(403,'Use this website to make account changes.');
    if(!(request.headers.get('content-type')||'').startsWith('application/json'))failure(415,'Send an application/json request.');
    const raw=await request.text();if(Buffer.byteLength(raw)>16000)failure(413,'Account request is too large.');
    try{const data=JSON.parse(raw);if(data&&typeof data==='object'&&!Array.isArray(data))return data;}catch{}
    failure(400,'Invalid account request.');
  }
  const requireIdentity=identity=>{if(!identity)failure(401,'Sign in to open your company workspace.');};
  const requireAdmin=identity=>{requireIdentity(identity);if(!['owner','admin'].includes(identity.role))failure(403,'Company administrator access is required.');};
  const platformAdmin=createPlatformAdmin({db,now,readInput:input,hashPassword:hashUserPassword,onCompanySuspended});
  async function handle(request,identity,{address='unknown'}={}){
    try{
      const path=new URL(request.url).pathname,method=request.method;
      if(path.startsWith('/api/admin/'))return await platformAdmin.handle(request,identity);
      if(path==='/api/auth/login'&&method==='POST'){
        const data=await input(request),email=normalizeEmail(data.email),time=now(),window=Math.floor(time/900000),keys=['ip:'+digest(address),'email:'+digest(email)];
        await db.batch([statement('DELETE FROM auth_rate_limits WHERE window_id<?',window-1),...keys.map(key=>statement('INSERT INTO auth_rate_limits(key,window_id,attempts) VALUES (?,?,1) ON CONFLICT(key,window_id) DO UPDATE SET attempts=attempts+1',key,window))]);
        for(let i=0;i<keys.length;i++){const rate=await first('SELECT attempts FROM auth_rate_limits WHERE key=? AND window_id=?',keys[i],window);if(rate.attempts>(i?10:40))return json({error:'Too many sign-in attempts. Try again in 15 minutes.'},429,{'Retry-After':'900'});}
        const user=validEmail(email)?await first('SELECT * FROM users WHERE email=? AND active=1',email):null;
        const correct=await verify(data.password,user?.password_hash||dummyHash);
        if(!user||!correct)failure(401,'Email or password is incorrect.');
        const membership=await first('SELECT m.company_id,c.active FROM company_memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=? AND (c.active=1 OR ?=1) ORDER BY c.active DESC,m.created_at,m.company_id LIMIT 1',user.id,user.is_platform_admin);
        if(!membership)failure(403,'This user does not belong to a company.');
        const old=await current(request),setCookie=await newSession(user.id,membership.company_id,request,old?.token_hash);
        return json({ok:true,redirectTo:membership.active?'/app':'/admin'},200,{'Set-Cookie':setCookie});
      }
      if(path==='/api/auth/me'&&method==='GET'){requireIdentity(identity);return json(await profile(identity));}
      if(path==='/api/auth/logout'&&method==='POST'){
        await input(request);if(identity)await statement('DELETE FROM user_sessions WHERE token_hash=?',identity.token_hash).run();
        return json({ok:true},200,{'Set-Cookie':cookie(request,'',0)});
      }
      if(path==='/api/auth/password'&&method==='POST'){
        requireIdentity(identity);const data=await input(request),user=await first('SELECT password_hash FROM users WHERE id=?',identity.user_id);
        if(!await verify(data.currentPassword,user.password_hash))failure(400,'Current password is incorrect.');
        const nextHash=await hashUserPassword(data.newPassword);
        await db.batch([statement('UPDATE users SET password_hash=? WHERE id=? AND password_hash=?',nextHash,identity.user_id,user.password_hash),statement('DELETE FROM user_sessions WHERE user_id=? AND token_hash!=?',identity.user_id,identity.token_hash)]);
        return json({ok:true});
      }
      if(path==='/api/auth/company'&&method==='POST'){
        requireIdentity(identity);const data=await input(request),membership=await first('SELECT m.company_id FROM company_memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=? AND m.company_id=? AND (c.active=1 OR ?=1)',identity.user_id,typeof data.companyId==='string'?data.companyId:'',identity.is_platform_admin);
        if(!membership)failure(403,'This company is not available to your account.');
        return json({ok:true},200,{'Set-Cookie':await newSession(identity.user_id,membership.company_id,request,identity.token_hash)});
      }
      if(path==='/api/company'&&method==='GET'){requireIdentity(identity);return json(await profile(identity));}
      if(path==='/api/company/users'&&method==='GET'){
        requireAdmin(identity);return json({users:await rows('SELECT u.id,u.email,u.name,u.active,m.role FROM company_memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=? ORDER BY u.name,u.email',identity.company_id)});
      }
      if(path==='/api/company/users'&&method==='POST'){
        requireAdmin(identity);const data=await input(request),email=normalizeEmail(data.email),name=text(data.name,100,'name'),role=data.role||'member';
        if(!validEmail(email)||!['admin','member'].includes(role))failure(400,'Enter a valid email and company role.');
        // An existing user's password and profile are never overwritten by a
        // different company's administrator adding that user to their team.
        const existing=await first('SELECT id FROM users WHERE email=?',email),id=existing?.id||randomUUID(),time=now();
        const queries=[];
        if(!existing)queries.push(statement('INSERT INTO users(id,email,name,password_hash,is_platform_admin,active,created_at) VALUES (?,?,?,?,0,1,?)',id,email,name,await hashUserPassword(data.password),time));
        queries.push(statement('INSERT OR IGNORE INTO company_memberships(company_id,user_id,role,created_at) VALUES (?,?,?,?)',identity.company_id,id,role,time));
        await db.batch(queries);return json({ok:true},201);
      }
      if(path==='/api/companies'&&method==='POST'){
        requireIdentity(identity);if(!identity.is_platform_admin)failure(403,'Platform administrator access is required.');
        const data=await input(request),name=text(data.name,120,'company name'),id='company-'+randomUUID(),time=now();
        await db.batch([statement('INSERT INTO companies(id,name,created_at) VALUES (?,?,?)',id,name,time),statement("INSERT INTO company_memberships(company_id,user_id,role,created_at) VALUES (?,?,'owner',?)",id,identity.user_id,time)]);
        return json({company:{id,name}},201);
      }
      return json({error:'Account endpoint not found.'},404);
    }catch(error){if(error.status)return json({error:error.message},error.status);throw error;}
  }
  return {current,profile,handle};
}
