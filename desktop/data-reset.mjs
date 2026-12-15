// Local platform reset: staged until restart, with originals and license protected.
import fs from 'node:fs';
import path from 'node:path';
export const RESET_CONFIRMATION = '0000000000';
export async function prepareFullReset({ backend, claims, confirmation, makeBackup, verifyCloudBackup, dataDir }) {
  if (confirmation !== RESET_CONFIRMATION) throw new Error('رمز التأكيد لازم يكون عشرة أصفار');
  const allowed = await backend.db.asRole(claims, tx => tx.query("SELECT public.has_role(auth.uid(),'admin') AS ok"));
  if (!allowed.rows[0]?.ok) throw new Error('الحذف متاح للمدير فقط');
  if (fs.existsSync(path.join(dataDir,'pending-delete.json'))) throw new Error('الحذف جاهز؛ أعد تشغيل المنظومة');
  const cloud = await verifyCloudBackup();
  if (!cloud?.id) throw new Error('ارفع نسخة من النسخ الاحتياطية على Google Drive، بعدها احذف');
  const backup = await makeBackup('before-delete');
  await verifyCloudBackup();
  if (!backup?.name) throw new Error('تعذّر حفظ نسخة الأمان؛ لم يتم الحذف');
  const file=path.join(dataDir,'pending-delete.json'), temp=file+'.partial';
  const fd=fs.openSync(temp,'w',0o600);
  try { fs.writeFileSync(fd,JSON.stringify({version:1,backup:backup.name,cloudId:cloud.id}));fs.fsyncSync(fd); } finally {fs.closeSync(fd);}
  fs.renameSync(temp,file);
  return {ok:true,restartRequired:true,backup:backup.name};
}
export function applyPendingReset(dataDir) {
  const marker=path.join(dataDir,'pending-delete.json');
  if (!fs.existsSync(marker)) return false;
  const pending=JSON.parse(fs.readFileSync(marker,'utf8'));
  if (pending.version!==1 || !pending.cloudId || !pending.backup || path.basename(pending.backup)!==pending.backup || !fs.existsSync(path.join(dataDir,'full-backups',pending.backup))) throw new Error('نسخة أمان الحذف غير متوفرة؛ لم يتم الحذف');
  const licenseFile=path.join(dataDir,'license.json');
  const original=fs.readFileSync(licenseFile,'utf8'), state=JSON.parse(original);
  fs.writeFileSync(path.join(dataDir,'cache-reset-pending'),'1',{mode:0o600});
  const preserved=path.join(dataDir,'before-delete-'+new Date().toISOString().replace(/[:.]/g,'-'));
  fs.mkdirSync(preserved);
  const moved=[];
  try {
    for(const name of ['pgdata','files','brand','secrets.json','backup-preferences.json','backups']) {
      const source=path.join(dataDir,name);
      if(fs.existsSync(source)){fs.renameSync(source,path.join(preserved,name));moved.push(name);}
    }
    delete state.logoDone;
    fs.writeFileSync(licenseFile+'.partial',JSON.stringify(state),{mode:0o600});
    fs.renameSync(licenseFile+'.partial',licenseFile);
    fs.renameSync(marker,path.join(preserved,'applied-delete.json'));
    return true;
  } catch(error) {
    fs.writeFileSync(licenseFile,original,{mode:0o600});
    for(const name of moved.reverse()) fs.renameSync(path.join(preserved,name),path.join(dataDir,name));
    throw error;
  }
}
