// Seller-only tool. Never bundle the private key with the customer application.
import crypto from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export function generateLicense(device,privateKey) {
  if(!/^MZY-(?:[A-F0-9]{6}-){3}[A-F0-9]{6}$/.test(device))throw new Error('معرّف الجهاز غير صحيح');
  const payload=Buffer.from(JSON.stringify({version:1,device})).toString('base64url');
  return `MZY1.${payload}.${crypto.sign(null,Buffer.from(payload),privateKey).toString('base64url')}`;
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});
  try {const device=(process.argv[2]||await rl.question('معرّف جهاز الزبون: ')).trim().toUpperCase();const key=fs.readFileSync(process.argv[3]||path.join(path.dirname(fileURLToPath(import.meta.url)),'Mazaya-license-private.pem'),'utf8');console.log('\n'+generateLicense(device,key)+'\n');}catch(e){console.error(e.message);process.exitCode=1;}finally{rl.close();}
}
