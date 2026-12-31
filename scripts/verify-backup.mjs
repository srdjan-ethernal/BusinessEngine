import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Opens an existing COPY read-only. No schema migrations, workers or connectors.
export async function inspectBackup(filename){
 const path=resolve(filename),before=await stat(path);if(!before.isFile())throw Error('Choose an existing SQLite backup file.');
 const db=new DatabaseSync(path,{readOnly:true});let result;
 try{
  db.exec('BEGIN');
  const checks=db.prepare('PRAGMA quick_check').all(),foreignKeys=db.prepare('PRAGMA foreign_key_check').all();
  const expected=['forge_projects','forge_blueprints','forge_partners','forge_pilots','forge_events','forge_video_reviews','project_finance','project_finance_versions','market_experiments','market_experiment_versions','market_source_links','market_interviews','market_interview_versions','market_interview_publications','market_observations','market_conclusions','project_decisions','project_decision_versions','crm_workspaces','crm_records','crm_events','crm_requests','crm_intros','crm_imports','crm_external_links','crm_sales_links','crm_materials','crm_ai_jobs','crm_ai_requests','crm_connections','crm_enrichments','businesses','jobs','pmf_runs','pmf_checkpoints','plan_dossiers','idea_evaluations','users','user_sessions','marketing_campaigns','marketing_media_jobs','sales_quotes','sales_receipts','sales_email_approvals','sales_email_outbox','sales_email_sequences','project_limits','project_price_rates','project_pilot_events','comparative_pilots','comparative_entries','comparative_reviews','comparative_reports','project_knowledge','project_theses','project_evidence','project_claims','project_claim_versions','project_claim_evidence','project_evidence_details','project_evidence_reviews','project_evidence_fetches'];
  const present=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r=>r.name));
  const counts=Object.fromEntries(expected.filter(name=>present.has(name)).map(name=>[name,db.prepare('SELECT COUNT(*) AS count FROM '+name).get().count]));
  const statuses=table=>present.has(table)?db.prepare('SELECT status,COUNT(*) AS count FROM '+table+' GROUP BY status ORDER BY status').all().map(r=>({...r})):[];
  const projects=present.has('businesses')?db.prepare("SELECT SUM(CASE WHEN json_valid(record_json) THEN 0 ELSE 1 END) AS invalidJson,SUM(CASE WHEN json_valid(record_json) THEN CASE WHEN COALESCE(json_extract(record_json,'$.archivedAt'),0)>0 THEN 1 ELSE 0 END ELSE 0 END) AS archived FROM businesses").get():{};
  const pdfHeaders=present.has('plan_dossiers')?db.prepare("SELECT COUNT(*) AS count FROM plan_dossiers WHERE substr(pdf_bytes,1,5)!=X'255044462D'").get().count:0;
  result={schema:1,inspection:'Read-only copy inspection; no migrations, workers, provider calls or email sending.',quickCheck:checks.every(r=>Object.values(r)[0]==='ok')?'ok':'failed',foreignKeyViolations:foreignKeys.length,counts,missingTables:expected.filter(name=>!present.has(name)),archivedProjects:projects.archived||0,invalidProjectJson:projects.invalidJson||0,invalidPdfHeaders:pdfHeaders,jobStatuses:statuses('jobs'),emailMessageStatuses:statuses('sales_email_outbox'),emailSequenceStatuses:statuses('sales_email_sequences')};
  db.exec('ROLLBACK');
 }finally{db.close();}
 const digest=createHash('sha256');for await(const chunk of createReadStream(path))digest.update(chunk);const after=await stat(path);
 if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw Error('The file changed during inspection. Use a stopped-app backup or a consistent SQLite snapshot.');
 result.sha256=digest.digest('hex');result.scope='SQLite structure, retained metadata and PDF headers only. Main-file hash excludes separate keys/configuration and WAL files; use a consistent copied snapshot.';result.ok=result.quickCheck==='ok'&&result.foreignKeyViolations===0&&result.invalidProjectJson===0&&result.invalidPdfHeaders===0;
 return result;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==3){process.stderr.write('Usage: node scripts/verify-backup.mjs /absolute/path/to/COPIED-database.sqlite\n');process.exitCode=1;}
 else try{const result=await inspectBackup(process.argv[2]);process.stdout.write(JSON.stringify(result,null,2)+'\n');if(!result.ok)process.exitCode=1;}catch{process.stderr.write('Backup inspection failed. Check the copied file, read permissions and SQLite integrity. No application workers were started.\n');process.exitCode=1;}
}
