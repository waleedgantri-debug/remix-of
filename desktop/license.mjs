// Device-bound offline licenses: verification key only ships with the buyer app.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { LICENSE_PUBLIC_KEY } from './license-public.mjs';
export function deviceId(dataDir) {
  // Windows MachineGuid survives app updates; fallback install identity is stored once.
  let machine;
  if (process.platform === 'win32') {
    try { const { execFileSync } = process.getBuiltinModule('node:child_process'); machine = execFileSync('reg.exe', ['query','HKLM\\SOFTWARE\\Microsoft\\Cryptography','/v','MachineGuid'], { encoding:'utf8', windowsHide:true }).match(/MachineGuid\s+REG_SZ\s+(\S+)/)?.[1]; } catch {}
  }
  const file = path.join(dataDir,'device-id');
  if (!machine) { if (!fs.existsSync(file)) fs.writeFileSync(file,crypto.randomUUID(),{mode:0o600}); machine=fs.readFileSync(file,'utf8'); }
  return 'MZY-'+crypto.createHash('sha256').update(machine+'|'+os.platform()).digest('hex').slice(0,24).toUpperCase().match(/.{1,6}/g).join('-');
}
export function verifyLicense(code,id,key=LICENSE_PUBLIC_KEY) {
  try { const [prefix,payload,sig,...extra]=String(code).trim().split('.'); if(prefix!=='MZY1'||!payload||!sig||extra.length) return false;
    const parsed=JSON.parse(Buffer.from(payload,'base64url').toString());
    return parsed.device===id && parsed.version===1 && crypto.verify(null,Buffer.from(payload),key,Buffer.from(sig,'base64url'));
  } catch { return false; }
}
export class License {
  constructor(dataDir) {
    fs.mkdirSync(dataDir,{recursive:true}); this.file=path.join(dataDir,'license.json');this.brandDir=path.join(dataDir,'brand');this.deviceId=deviceId(dataDir);
    try { this.state=JSON.parse(fs.readFileSync(this.file,'utf8')); } catch { this.state={}; }
    // Old activation flags alone are not proof of a device-bound license.
  }
  save() { const tmp=this.file+'.partial';fs.writeFileSync(tmp,JSON.stringify(this.state,null,2),{mode:0o600});fs.renameSync(tmp,this.file); }
  status() { return {activated:verifyLicense(this.state.code,this.deviceId),deviceId:this.deviceId,logoDone:Boolean(this.state.logoDone)}; }
  activate(code) { if(!verifyLicense(code,this.deviceId))return false;this.state.code=String(code).trim();this.state.activated=true;this.state.activatedAt=Date.now();this.save();return true; }
  logoSaved() {this.state.logoDone=true;this.save();}
  gate() {const s=this.status();return !s.activated?'license':!s.logoDone?'logo':null;}
}
