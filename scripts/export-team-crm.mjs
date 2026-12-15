import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,lstat} from 'node:fs/promises';
import {resolve,dirname,basename,join} from 'node:path';
import {fileURLToPath} from 'node:url';

// Explicit allowlists: authentication fields, privilege flags, subscribe/reset tokens
// and provider keys can never be selected, even when the source schema adds fields.
export const CRM_EXPORT_FIELDS={
 Projects:['Id','Name','Description','Tags','TargetCompanies','TargetRegions','Website','LinkedIn','Twitter','OrganizationId','OutreachTemplate','LastDigestSentAt','CreatedAt'],
 Organizations:['Id','Name'],TeamMembers:['Id','Name','Email','Active','OrganizationId','CreatedAt'],
 Companies:['Id','ProjectId','Name','Website','Notes','Category'],
 Contacts:['Id','ProjectId','CompanyId','Name','Position','Email','LinkedIn','Phone','Twitter','LinkedInConnection','OwnerId','ClaimedById','Source','Outreach1SentAt','Outreach2SentAt','PhoneCalledAt','EmailSentAt','OutreachStatus','StatusChangedAt','Watch','OptedOut','CreatedAt'],
 Actions:['Id','ProjectId','CompanyId','ContactId','Title','Type','Status','Outcome','DueDate','Owner','Notes','CreatedAt'],ActionComments:['Id','ActionId','Author','Body','CreatedAt'],
 Posts:['Id','ProjectId','Channel','Week','Seq','Theme','Body','SourceSlide','Status','PostedAt','PostUrl','CreatedAt'],
 Subscribers:['Id','ProjectId','Email','Name','Unsubscribed','CreatedAt'],MarketingFiles:['Id','ProjectId','FileName','ContentType','Size','UploadedAt'],
 Categories:['Id','Name'],Regions:['Id','Name'],CompanyCategory:['CompanyId','CategoryId'],CompanyRegion:['CompanyId','RegionId']
};
const quote=v=>'"'+v.replaceAll('"','""')+'"',numeric=v=>{if(!/^\d{1,10}$/.test(String(v)))throw Error('Choose a numeric source project ID.');return String(Number(v));};
export function openTeamCrmSource({database,postgres=false,env=process.env}={}){
 if(postgres){
  if(!env.TEAM_CRM_DATABASE_URL)throw Error('Set TEAM_CRM_DATABASE_URL privately on the source machine; never paste it in chat.');
  const url=new URL(env.TEAM_CRM_DATABASE_URL);if(!['postgres:','postgresql:'].includes(url.protocol))throw Error('Use a PostgreSQL database URL.');
  const sslmode=url.searchParams.get('sslmode')||'verify-full';if(sslmode!=='verify-full')throw Error('Use sslmode=verify-full with the provider CA certificate.');
  const pgEnv={...env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGDATABASE:decodeURIComponent(url.pathname.slice(1)),PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGSSLMODE:sslmode,PGCONNECT_TIMEOUT:'15',PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=30000 -c search_path=pg_catalog,public',PGAPPNAME:'FORGE read-only CRM exporter'};delete pgEnv.TEAM_CRM_DATABASE_URL;delete pgEnv.PGSERVICE;delete pgEnv.PGSERVICEFILE;
  // One psql invocation, one consistent repeatable-read snapshot. SQL is sent over
  // stdin; no connection URL/password in command-line arguments or diagnostics.
  const query=sql=>{try{return JSON.parse(execFileSync('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-f','-'],{env:pgEnv,input:sql,encoding:'utf8',maxBuffer:90*1024*1024,stdio:['pipe','pipe','pipe'],windowsHide:true}).trim()||'null');}catch{throw Error('Read-only PostgreSQL export failed. Check psql, verified TLS, database access and schema. No credentials or source rows are printed.');}};
  return {postgres:true,query,close(){}};
 }
 if(!database)throw Error('Choose --sqlite /private/path/crm.db, or --postgres with a private environment variable.');
 const db=new DatabaseSync(resolve(database),{readOnly:true});db.exec('PRAGMA query_only=ON; BEGIN');return {postgres:false,query:sql=>db.prepare(sql).all(),close(){db.exec('ROLLBACK');db.close();}};
}
export async function exportTeamCrm({source,projectId,out,list=false}={}){
 const schema=source.postgres?source.query("SELECT COALESCE(json_agg(t),'[]'::json) FROM (SELECT table_name AS \"table\",column_name AS \"column\" FROM information_schema.columns WHERE table_schema='public') t;"):source.query("SELECT name AS 'table' FROM sqlite_schema WHERE type='table'").flatMap(t=>source.query('PRAGMA table_info('+quote(t.table)+')').map(c=>({table:t.table,column:c.name})));
 const tables=new Map();for(const r of schema){if(!tables.has(r.table))tables.set(r.table,[]);tables.get(r.table).push(r.column);}
 if(!tables.has('Projects'))throw Error('The source has no supported Team CRM Projects table.');
 const select=(table,where='1=1')=>{const cols=(CRM_EXPORT_FIELDS[table]||[]).filter(c=>tables.get(table)?.includes(c));return cols.length?'SELECT '+cols.map(quote).join(',')+' FROM '+quote(table)+' WHERE '+where:null;};
 const projectsSQL=select('Projects'),projects=source.postgres?source.query("SELECT COALESCE(json_agg(p),'[]'::json) FROM ("+projectsSQL+") p;"):source.query(projectsSQL);
 if(list)return {projects:projects.map(p=>({id:p.Id,name:p.Name,organizationId:p.OrganizationId})),notice:'Project metadata only. No contacts, credentials or attachment bytes printed.'};
 const pid=numeric(projectId),project=projects.find(p=>String(p.Id)===pid);if(!project)throw Error('Source project not found. Run --list-projects first.');if(!out)throw Error('Choose a new private output folder with --out.');
 const folder=resolve(out);for(let dir=folder;;dir=dirname(dir)){try{if((await lstat(join(dir,'.git'))).isDirectory()||(await lstat(join(dir,'.git'))).isFile())throw Error('Choose an export directory outside every Git checkout.');}catch(e){if(e.code!=='ENOENT')throw e;}if(dirname(dir)===dir)break;}
 try{await lstat(folder);throw Error('The export folder already exists. Choose a new folder to avoid overwriting data.');}catch(e){if(e.code!=='ENOENT')throw e;}
 const org=project.OrganizationId==null?null:numeric(project.OrganizationId),companyScope='"CompanyId" IN(SELECT "Id" FROM "Companies" WHERE "ProjectId"='+pid+')';
 const where={Projects:'"Id"='+pid,Organizations:org?'"Id"='+org:'1=0',TeamMembers:org?'"OrganizationId"='+org:'1=0',ActionComments:'"ActionId" IN(SELECT "Id" FROM "Actions" WHERE "ProjectId"='+pid+')',CompanyCategory:companyScope,CompanyRegion:companyScope,Categories:'"Id" IN(SELECT "CategoryId" FROM "CompanyCategory" WHERE '+companyScope+')',Regions:'"Id" IN(SELECT "RegionId" FROM "CompanyRegion" WHERE '+companyScope+')'};
 if(!tables.has('CompanyCategory'))where.Categories='1=0';if(!tables.has('CompanyRegion'))where.Regions='1=0';
 const queries=Object.keys(CRM_EXPORT_FIELDS).map(table=>[table,select(table,where[table]||'"ProjectId"='+pid)]).filter(([,q])=>q);
 // All data for PostgreSQL is captured in ONE read-only transaction; attachments
 // are encoded within the same snapshot. The JSON is never logged to stdout.
 let data;if(source.postgres){const parts=queries.map(([t,q])=>"'"+t+"',(SELECT COALESCE(json_agg(r),'[]'::json) FROM ("+q+") r)");const fileData=tables.get('MarketingFiles')?.includes('Data')?",'AttachmentBytes',(SELECT COALESCE(json_agg(r),'[]'::json) FROM (SELECT \"Id\",encode(\"Data\",'base64') AS \"Base64\" FROM \"MarketingFiles\" WHERE \"ProjectId\"="+pid+") r)":'';data=source.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT json_build_object('+parts.join(',')+fileData+');\nROLLBACK;');}
 else {data=Object.fromEntries(queries.map(([t,q])=>[t,source.query(q)]));if(tables.get('MarketingFiles')?.includes('Data'))data.AttachmentBytes=source.query('SELECT "Id","Data" FROM "MarketingFiles" WHERE "ProjectId"='+pid).map(r=>({Id:r.Id,Base64:Buffer.from(r.Data||[]).toString('base64')}));}
 const totalRecords=Object.entries(data).filter(([t])=>t!=='AttachmentBytes').reduce((sum,[,rows])=>sum+rows.length,0);
 const files=data.MarketingFiles||[],blobs=new Map((data.AttachmentBytes||[]).map(b=>[String(b.Id),b.Base64]));delete data.AttachmentBytes;const planned=[];let totalBytes=0;
 for(const f of files){const bytes=Buffer.from(blobs.get(String(f.Id))||'','base64');if(bytes.length>20*1024*1024)throw Error('A source attachment exceeds 20 MB. Transfer a smaller version separately.');totalBytes+=bytes.length;if(totalBytes>200*1024*1024||files.length>100)throw Error('Source files exceed the FORGE project storage allowance. Export selected files separately.');f.FileName=basename(String(f.FileName||'material').replaceAll('\\','/')).replace(/[^\p{L}\p{N}._ -]/gu,'_').slice(-180);f.Path='materials/'+f.Id+'-'+f.FileName;f.Sha256=createHash('sha256').update(bytes).digest('hex');f.Size=bytes.length;planned.push({path:f.Path,bytes});}
 const base={application:'TeamCRM',schema:1,sourceCommit:'9be74ee308ef1d7432fad9ec1a0576d1ac9a365a',exportedAt:new Date().toISOString(),project:data.Projects?.[0]||project,notice:'Private export. Login hashes, privilege flags, reset/setup tokens, subscription secrets and provider keys are excluded. Previous outreach remains historical, not a new sending instruction.'};
 // Batches preserve dependency order: accounts → contacts → actions → comments.
 // Stable source IDs let later packages link to already imported records.
 const primary=['Companies','Contacts','Actions','ActionComments','Posts','Subscribers'],metadata=Object.fromEntries(Object.entries(data).filter(([t])=>!primary.includes(t)&&t!=='MarketingFiles')),packages=[];
 let batch={},count=0;const encode=b=>JSON.stringify({...base,tables:{...metadata,...b}});
 if(Buffer.byteLength(encode({}))>1600000)throw Error('Source project metadata exceeds one import package. Export selected category/region metadata separately.');
 for(const table of primary)for(const row of data[table]||[]){const next={...batch,[table]:[...(batch[table]||[]),row]};if(count>=3000||Buffer.byteLength(encode(next))>1850000){if(!count)throw Error('One source record exceeds an import package. Export a shorter copy separately.');packages.push(encode(batch));batch={[table]:[row]};count=1;if(Buffer.byteLength(encode(batch))>1850000)throw Error('One source record exceeds an import package.');}else {batch=next;count++;}}
 if(files.length){const next={...batch,MarketingFiles:files};if(Buffer.byteLength(encode(next))>1850000){if(count)packages.push(encode(batch));batch={MarketingFiles:files};}else batch=next;}
 if(Object.keys(batch).length)packages.push(encode(batch));if(!packages.length)throw Error('No supported source records or files to export.');
 const packageNames=packages.map((_,i)=>packages.length===1?'team-crm.json':'team-crm-'+String(i+1).padStart(3,'0')+'.json');
 await mkdir(folder,{mode:0o700});if(planned.length)await mkdir(join(folder,'materials'),{mode:0o700});for(const f of planned)await writeFile(join(folder,f.path),f.bytes,{flag:'wx',mode:0o600});for(const [i,json]of packages.entries())await writeFile(join(folder,packageNames[i]),json,{flag:'wx',mode:0o600});
 const manifest={ok:true,projectId:pid,records:totalRecords,materials:files.length,packages:packageNames,counts:Object.fromEntries(Object.entries(data).map(([t,rows])=>[t,rows.length])),notice:'Import packages in the listed order using the SAME source instance name and source project ID. Map private owners, preview and commit each package. Transfer original files in Materials. No outreach/subscriptions are activated.'};await writeFile(join(folder,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});
 return {...manifest,output:folder,notice:manifest.notice+' Keep this folder private, outside Git.'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 let source;try{const args=process.argv.slice(2),allowed=['--sqlite','--postgres','--project','--out','--list-projects'];for(let i=0;i<args.length;i++){if(!allowed.includes(args[i]))throw Error('Unsupported option.');if(['--sqlite','--project','--out'].includes(args[i]))i++;}const value=k=>args.includes(k)?args[args.indexOf(k)+1]:undefined;source=openTeamCrmSource({database:value('--sqlite'),postgres:args.includes('--postgres')});const result=await exportTeamCrm({source,projectId:value('--project'),out:value('--out'),list:args.includes('--list-projects')});process.stdout.write(JSON.stringify(result,null,2)+'\n');}catch(e){process.stderr.write((e.message?.includes('export')||e.message?.startsWith('Choose')||e.message?.startsWith('Use ')||e.message?.startsWith('Set ')||e.message?.startsWith('The source')||e.message?.startsWith('Source')?e.message:'Export failed. Check source access and choose a new private output folder. No credentials or source contact rows were printed.')+'\n');process.exitCode=1;}finally{source?.close();}
}
