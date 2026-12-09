import {randomBytes} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
export async function loadMarketingKey(filename){
 if(filename===':memory:')return randomBytes(32);
 const path=filename+'.marketing.key';
 try{return validate(await readFile(path,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 try{const value=randomBytes(32).toString('hex');await writeFile(path,value,{flag:'wx',mode:0o600});return validate(value);}catch(error){if(error.code!=='EEXIST')throw error;return validate(await readFile(path,'utf8'));}
}
function validate(value){if(!/^[a-f0-9]{64}$/.test(value.trim()))throw new Error('The marketing credential encryption key is invalid. Restore its backup.');return Buffer.from(value.trim(),'hex');}
