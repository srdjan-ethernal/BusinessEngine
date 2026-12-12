import {randomUUID} from 'node:crypto';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(status,message)=>{const error=new Error(message);error.status=status;throw error;};
const nonempty=(value,max,label)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max)fail(400,'Enter a valid '+label+'.');return value.trim();};
const flag=(value,fallback)=>{if(value===undefined)return fallback;if(typeof value!=='boolean')fail(400,'Status and administrator settings must be true or false.');return value;};
const actorGuard='EXISTS(SELECT 1 FROM users actor WHERE actor.id=? AND actor.active=1 AND actor.is_platform_admin=1)';

export function createPlatformAdmin({db,now=Date.now,readInput,hashPassword,onCompanySuspended=async()=>{}}){
  const st=(sql,...values)=>db.prepare(sql).bind(...values),one=(sql,...values)=>st(sql,...values).first();
  const all=async(sql,...values)=>(await st(sql,...values).all()).results;
  function suspension(companyId,time,actor){
    const gated=(sql,...values)=>st(sql+' AND '+actorGuard,...values,actor);
    return [
      gated("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',CASE WHEN COALESCE(json_extract(record_json,'$.archivedAt'),0)=0 THEN ? ELSE json_extract(record_json,'$.archivedAt') END),revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=?",time,randomUUID(),time,companyId),
      gated("UPDATE jobs SET elapsed_ms=CASE WHEN status='running' THEN MIN(duration_ms,elapsed_ms+MAX(0,?-started_at)) ELSE elapsed_ms END,status=CASE WHEN status='running' THEN 'paused' ELSE status END,started_at=0,token=CASE WHEN status IN ('running','paused') THEN ? ELSE token END,last_error=NULL,updated_at=? WHERE owner_id=?",time,randomUUID(),time,companyId),
      gated("UPDATE pmf_runs SET status='paused',lease_token='',lease_expires=0,updated_at=? WHERE owner_id=? AND status IN ('running','paused')",time,companyId),
      gated("UPDATE project_pitches SET status='failed',error='Company deactivated. Restore the company and project before requesting a new version.',lease_expires=0,updated_at=? WHERE owner_id=? AND status IN ('queued','running')",time,companyId),
      gated('UPDATE marketing_campaigns SET automation_enabled=0,revision=revision+1,updated_at=? WHERE owner_id=?',time,companyId),
      gated("UPDATE marketing_posts SET status='draft',updated_at=? WHERE status='scheduled' AND campaign_id IN (SELECT id FROM marketing_campaigns WHERE owner_id=?)",time,companyId),
      gated("UPDATE marketing_media_jobs SET status='cancelled',error='Company deactivated.',lease_token='',lease_expires=0,updated_at=? WHERE status IN ('queued','running') AND campaign_id IN (SELECT id FROM marketing_campaigns WHERE owner_id=?)",time,companyId),
      gated('UPDATE sales_workspaces SET revision=revision+1,updated_at=? WHERE owner_id=?',time,companyId),
      ...['sales_automation_settings','sales_email_settings'].map(table=>gated(`UPDATE ${table} SET enabled=0,updated_at=? WHERE workspace_id IN (SELECT id FROM sales_workspaces WHERE owner_id=?)`,time,companyId)),
      gated("UPDATE sales_ai_jobs SET status='cancelled',error='Company deactivated.',retry_at=NULL,lease_token='',lease_expires=0,updated_at=? WHERE owner_id=? AND status IN ('queued','running','failed')",time,companyId),
      // Keep platform administrators' sessions so they can reactivate the
      // company from /admin even when it is their only membership.
      gated('DELETE FROM user_sessions WHERE company_id=? AND user_id IN (SELECT id FROM users WHERE is_platform_admin=0)',companyId)
    ];
  }
  async function memberships(value){
    if(!Array.isArray(value)||value.length>100)fail(400,'Choose up to 100 company memberships.');
    const seen=new Set();
    for(const item of value){
      if(!item||typeof item.companyId!=='string'||seen.has(item.companyId)||!['owner','admin','member'].includes(item.role))fail(400,'Choose unique companies and a valid role for each membership.');
      if(!await one('SELECT id FROM companies WHERE id=?',item.companyId))fail(400,'One of the selected companies no longer exists.');
      seen.add(item.companyId);
    }
    return value.map(item=>({companyId:item.companyId,role:item.role}));
  }
  async function handle(request,identity){
    try{
      if(!identity)fail(401,'Sign in to open administration.');
      if(!await one('SELECT id FROM users WHERE id=? AND active=1 AND is_platform_admin=1',identity.user_id))fail(403,'Platform administrator access is required.');
      const path=new URL(request.url).pathname,method=request.method,actor=identity.user_id;
      if(path==='/api/admin/overview'&&method==='GET'){
        const companies=await all('SELECT c.id,c.name,c.active,c.created_at,(SELECT COUNT(*) FROM company_memberships m WHERE m.company_id=c.id) AS user_count,(SELECT COUNT(*) FROM businesses b WHERE b.owner_id=c.id) AS project_count FROM companies c ORDER BY c.name,c.id');
        const users=await all('SELECT id,email,name,active,is_platform_admin,created_at FROM users ORDER BY name,email');
        const memberships=await all('SELECT m.company_id,m.user_id,m.role,c.name AS company_name,c.active AS company_active FROM company_memberships m JOIN companies c ON c.id=m.company_id ORDER BY c.name,m.user_id');
        return json({companies:companies.map(c=>({id:c.id,name:c.name,active:Boolean(c.active),createdAt:c.created_at,userCount:c.user_count,projectCount:c.project_count})),users:users.map(u=>({id:u.id,name:u.name,email:u.email,active:Boolean(u.active),isPlatformAdmin:Boolean(u.is_platform_admin),createdAt:u.created_at,memberships:memberships.filter(m=>m.user_id===u.id).map(m=>({companyId:m.company_id,companyName:m.company_name,companyActive:Boolean(m.company_active),role:m.role}))}))});
      }
      const company=/^\/api\/admin\/companies(?:\/([^/]+))?$/.exec(path),user=/^\/api\/admin\/users(?:\/([^/]+))?$/.exec(path);
      if(!['POST','PUT'].includes(method)||(!company&&!user))return json({error:'Admin endpoint not found.'},404);
      const data=await readInput(request),time=now();
      if(company){
        const id=company[1],existing=id?await one('SELECT * FROM companies WHERE id=?',id):null;
        if(id&&!existing)fail(404,'Company not found.');if((id&&method!=='PUT')||(!id&&method!=='POST'))fail(405,'Method not allowed.');
        const name=nonempty(data.name??existing?.name,120,'company name'),active=flag(data.active,Boolean(existing?.active??1));
        if(!id){
          const companyId='company-'+randomUUID(),ownerId=data.ownerId||actor;
          if(typeof ownerId!=='string'||!await one('SELECT id FROM users WHERE id=? AND active=1',ownerId))fail(400,'Choose an active company owner.');
          const result=await db.batch([st(`INSERT INTO companies(id,name,created_at,active) SELECT ?,?,?,? WHERE ${actorGuard}`,companyId,name,time,Number(active),actor),st(`INSERT INTO company_memberships(company_id,user_id,role,created_at) SELECT ?,?,'owner',? WHERE ${actorGuard}`,companyId,ownerId,time,actor)]);
          if(!result[0].meta.changes)fail(403,'Administrator access changed. Sign in again.');
          return json({company:{id:companyId,name,active}},201);
        }
        const queries=[st(`UPDATE companies SET name=?,active=? WHERE id=? AND ${actorGuard}`,name,Number(active),id,actor)];
        if(existing.active&&!active)queries.push(...suspension(id,time,actor));
        const result=await db.batch(queries);if(!result[0].meta.changes)fail(403,'Administrator access changed. Sign in again.');
        if(existing.active&&!active)await onCompanySuspended(id);
        return json({company:{id,name,active}});
      }
      const id=user[1],existing=id?await one('SELECT id,email,name,active,is_platform_admin FROM users WHERE id=?',id):null;
      if(id&&!existing)fail(404,'User not found.');if((id&&method!=='PUT')||(!id&&method!=='POST'))fail(405,'Method not allowed.');
      const email=nonempty(data.email??existing?.email,254,'email').toLowerCase(),name=nonempty(data.name??existing?.name,100,'name');
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Enter a valid email address.');
      const active=flag(data.active,Boolean(existing?.active??1)),admin=flag(data.isPlatformAdmin,Boolean(existing?.is_platform_admin??0));
      if(id===actor&&(!active||!admin))fail(409,'You cannot deactivate your own account or remove your own platform administrator access.');
      if(await one('SELECT id FROM users WHERE email=? AND id!=?',email,id||''))fail(409,'This email is already assigned to another user.');
      const selected=data.memberships===undefined&&existing?(await all('SELECT company_id AS companyId,role FROM company_memberships WHERE user_id=?',id)):await memberships(data.memberships);
      if(active&&!selected.length)fail(400,'An active user must belong to at least one company.');
      const password=data.password?await hashPassword(data.password):null;if(!existing&&!password)fail(400,'Enter an initial password for the new user.');
      const userId=id||randomUUID(),queries=[];
      if(existing){
        queries.push(st(`UPDATE users SET name=?,email=?,active=?,is_platform_admin=?${password?',password_hash=?':''} WHERE id=? AND ${actorGuard}`,name,email,Number(active),Number(admin),...(password?[password]:[]),userId,actor));
        queries.push(st(`DELETE FROM company_memberships WHERE user_id=? AND company_id NOT IN (SELECT json_extract(value,'$.companyId') FROM json_each(?)) AND ${actorGuard}`,userId,JSON.stringify(selected),actor));
      }else queries.push(st(`INSERT INTO users(id,email,name,password_hash,is_platform_admin,active,created_at) SELECT ?,?,?,?,?,?,? WHERE ${actorGuard}`,userId,email,name,password,Number(admin),Number(active),time,actor));
      for(const item of selected)queries.push(st(`INSERT INTO company_memberships(company_id,user_id,role,created_at) SELECT ?,?,?,? WHERE ${actorGuard} ON CONFLICT(company_id,user_id) DO UPDATE SET role=excluded.role`,item.companyId,userId,item.role,time,actor));
      if(existing&&(!active||password||email!==existing.email||admin!==Boolean(existing.is_platform_admin)))queries.push(st(`DELETE FROM user_sessions WHERE user_id=? AND ${actorGuard}`,userId,actor));
      const result=await db.batch(queries);if(!result[0].meta.changes)fail(403,'Administrator access changed. Sign in again.');
      return json({user:{id:userId,name,email,active,isPlatformAdmin:admin}},existing?200:201);
    }catch(error){
      if(error.status)return json({error:error.message},error.status);
      if(/last_platform_admin/.test(error.message||''))return json({error:'At least one active platform administrator must remain.'},409);
      if(/UNIQUE constraint failed: users.email/.test(error.message||''))return json({error:'This email is already assigned to another user.'},409);
      throw error;
    }
  }
  return {handle};
}
