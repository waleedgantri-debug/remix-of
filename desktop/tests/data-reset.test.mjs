import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareFullReset, applyPendingReset, RESET_CONFIRMATION } from '../data-reset.mjs';
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'mazaya-delete-'));
function fixture(allowed=true) {
 const dataDir=temp();let backups=0;
 return {dataDir,verifyCloudBackup:async()=>({id:'confirmed-drive-backup'}),claims:{sub:'manager',role:'authenticated'},backend:{db:{asRole:async(_claims,fn)=>fn({query:async()=>({rows:[{ok:allowed}]})})}},makeBackup:async()=>{backups++;fs.mkdirSync(path.join(dataDir,'full-backups'),{recursive:true});fs.writeFileSync(path.join(dataDir,'full-backups','safety.mzy'),'checked-backup');return {name:'safety.mzy'};},count:()=>backups};
}
test('deletion requires exactly ten zeroes',async()=>{
 assert.equal(RESET_CONFIRMATION,'0000000000');const f=fixture();
 for(const confirmation of ['','000000000','00000000000','0000000001',' 0000000000',0])await assert.rejects(prepareFullReset({...f,confirmation}),/عشرة أصفار/);
 assert.equal(f.count(),0);assert.equal(fs.existsSync(path.join(f.dataDir,'pending-delete.json')),false);
});
test('cashier cannot reset even with the correct confirmation',async()=>{const f=fixture(false);await assert.rejects(prepareFullReset({...f,confirmation:RESET_CONFIRMATION}),/للمدير/);assert.equal(f.count(),0);});
test('failed safety backup prevents any reset',async()=>{const f=fixture();await assert.rejects(prepareFullReset({...f,confirmation:RESET_CONFIRMATION,makeBackup:async()=>null}),/لم يتم الحذف/);assert.equal(fs.existsSync(path.join(f.dataDir,'pending-delete.json')),false);});
test('reset is staged without changing active data and executes only on restart',async()=>{
 const f=fixture();fs.mkdirSync(path.join(f.dataDir,'pgdata'));fs.writeFileSync(path.join(f.dataDir,'pgdata','invoice'),'saved-invoice');
 const result=await prepareFullReset({...f,confirmation:RESET_CONFIRMATION});assert.equal(result.restartRequired,true);assert.equal(f.count(),1);assert.equal(fs.readFileSync(path.join(f.dataDir,'pgdata','invoice'),'utf8'),'saved-invoice');
});
test('full reset removes database, accounts, settings and files from active paths but preserves device license and backups',async()=>{
 const f=fixture();for(const name of ['pgdata','files','brand','backups']){fs.mkdirSync(path.join(f.dataDir,name));fs.writeFileSync(path.join(f.dataDir,name,'original'),'customer-data');}
 for(const name of ['secrets.json','backup-preferences.json'])fs.writeFileSync(path.join(f.dataDir,name),'old-settings');
 const license={code:'device-bound-signature',activatedAt:123,logoDone:true};fs.writeFileSync(path.join(f.dataDir,'license.json'),JSON.stringify(license));fs.writeFileSync(path.join(f.dataDir,'device-id'),'same-device');
 await prepareFullReset({...f,confirmation:RESET_CONFIRMATION});assert.equal(applyPendingReset(f.dataDir),true);
 for(const name of ['pgdata','files','brand','secrets.json','backup-preferences.json','backups'])assert.equal(fs.existsSync(path.join(f.dataDir,name)),false);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.dataDir,'license.json'),'utf8')),{code:license.code,activatedAt:123});assert.equal(fs.readFileSync(path.join(f.dataDir,'device-id'),'utf8'),'same-device');assert.equal(fs.readFileSync(path.join(f.dataDir,'full-backups','safety.mzy'),'utf8'),'checked-backup');assert.equal(applyPendingReset(f.dataDir),false);
 const preserved=fs.readdirSync(f.dataDir).find(name=>name.startsWith('before-delete-'));assert.ok(preserved);assert.equal(fs.readFileSync(path.join(f.dataDir,preserved,'pgdata','original'),'utf8'),'customer-data');
});
test('missing backup stops application without touching current database',async()=>{const f=fixture();fs.writeFileSync(path.join(f.dataDir,'pending-delete.json'),JSON.stringify({version:1,backup:'missing.mzy'}));fs.mkdirSync(path.join(f.dataDir,'pgdata'));assert.throws(()=>applyPendingReset(f.dataDir),/لم يتم الحذف/);assert.equal(fs.existsSync(path.join(f.dataDir,'pgdata')),true);});

test('no confirmed current Drive backup prevents deletion and local staging',async()=>{const f=fixture();await assert.rejects(prepareFullReset({...f,confirmation:RESET_CONFIRMATION,verifyCloudBackup:async()=>{throw new Error('ارفع نسخة من النسخ الاحتياطية على Google Drive، بعدها احذف')}}),/Google Drive/);assert.equal(f.count(),0);assert.equal(fs.existsSync(path.join(f.dataDir,'pending-delete.json')),false);});
test('changes after cloud verification prevent staging until a new backup is uploaded',async()=>{const f=fixture();let checks=0;await assert.rejects(prepareFullReset({...f,confirmation:RESET_CONFIRMATION,verifyCloudBackup:async()=>{if(++checks===2)throw new Error('ارفع نسخة من النسخ الاحتياطية على Google Drive، بعدها احذف');return {id:'confirmed'};}}),/Google Drive/);assert.equal(fs.existsSync(path.join(f.dataDir,'pending-delete.json')),false);});
