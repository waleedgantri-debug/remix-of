import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { DesktopBackups, weekDue, dayKey, decodeBackup, safePath } from '../backup-service.mjs';
import { License, verifyLicense } from '../license.mjs';
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'mazaya-rules-'));
test('backup paths support Windows separators without weakening traversal protection',()=>{
 assert.equal(safePath('C:/tmp/backup-root','logos/logo.png',path.win32),'C:\\tmp\\backup-root\\logos\\logo.png');
 assert.equal(safePath('/tmp/backup-root','logos/logo.png',path.posix),'/tmp/backup-root/logos/logo.png');
 for(const paths of [path.win32,path.posix])for(const name of ['../outside','/outside','C:/outside','logo.png:stream','folder/../outside','folder\\outside'])assert.throws(()=>safePath('C:/tmp/backup-root',name,paths),/غير آمن/);
});
test('new install is locked immediately without a free trial',()=>{const dir=temp();const license=new License(dir);assert.equal(license.gate(),'license');assert.equal(license.activate('MTQ-POS-2026-LY-7781'),false);license.state.activated=true;assert.equal(license.gate(),'license');});
test('offline activation belongs only to the signed device',()=>{const{publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');const payload=Buffer.from(JSON.stringify({version:1,device:'MZY-ABCDEF-123456-ABCDEF-123456'})).toString('base64url');const code=`MZY1.${payload}.${crypto.sign(null,Buffer.from(payload),privateKey).toString('base64url')}`;assert.equal(verifyLicense(code,'MZY-ABCDEF-123456-ABCDEF-123456',publicKey),true);assert.equal(verifyLicense(code,'MZY-111111-123456-ABCDEF-123456',publicKey),false);assert.equal(verifyLicense(code+'x','MZY-ABCDEF-123456-ABCDEF-123456',publicKey),false);});
test('weekly upload waits seven full days after last confirmed success',()=>{const last=1000;assert.equal(weekDue(last,last+7*24*60*60*1000-1),false);assert.equal(weekDue(last,last+7*24*60*60*1000),true);assert.equal(weekDue(0,last),true);});
test('daily backups use the local calendar day',()=>{assert.equal(dayKey(new Date(2026,11,14,23,59)),'2026-12-14');assert.equal(dayKey(new Date(2026,11,15,0,0)),'2026-12-15');});
function service(dir,fetchImpl){return new DesktopBackups({dataDir:dir,backend:{db:{tables:new Map(),system:async fn=>fn({query:async()=>({rows:[{digest:'unchanged'}]})}),pg:{dumpDataDir:async()=>new Blob(['database-snapshot'])}}},seal:x=>x,unseal:x=>x,fetchImpl});}
test('full backup includes logos and storage and detects corruption',async()=>{const dir=temp();fs.mkdirSync(path.join(dir,'files'));fs.mkdirSync(path.join(dir,'brand'));fs.writeFileSync(path.join(dir,'files','receipt.png'),'receipt');fs.writeFileSync(path.join(dir,'brand','logo.png'),'logo');const b=service(dir);try{const saved=await b.make();const decoded=await decodeBackup(saved.bytes);assert.equal(Buffer.from(decoded.files[0].bytes,'base64').toString(),'receipt');assert.equal(Buffer.from(decoded.brand[0].bytes,'base64').toString(),'logo');decoded.database.sha256='bad';await assert.rejects(decodeBackup(zlib.gzipSync(JSON.stringify(decoded))),/تالفة/);}finally{b.close();}});
test('unsafe archive paths cannot overwrite files outside the restore folder',async()=>{const bytes=Buffer.from('x');const value={format:'mazaya-desktop',version:1,database:{bytes:bytes.toString('base64'),sha256:crypto.createHash('sha256').update(bytes).digest('hex')},files:[{path:'../outside',bytes:'eA==',sha256:crypto.createHash('sha256').update(bytes).digest('hex')}],brand:[]};await assert.rejects(decodeBackup(zlib.gzipSync(JSON.stringify(value))),/غير آمن/);});
test('daily scheduler saves once per day even without internet',async()=>{const b=service(temp(),async()=>{throw new Error('offline')});let saves=0;b.make=async()=>{saves++;return {name:'daily',bytes:Buffer.from('x')}};try{await b.tick();await b.tick();assert.equal(saves,1);assert.equal(b.settings.lastDay,dayKey());}finally{b.close();}});
test('failed upload never deletes old Drive backups or advances last-success',async()=>{let deletes=0;const b=service(temp(),async(url,options)=>{if(options.method==='PATCH')deletes++;throw new Error('offline')});b.settings.token=JSON.stringify({access_token:'test',expiresAt:Date.now()+1000000});b.settings.folderId='folder';b.settings.lastUpload=123;try{await assert.rejects(b.upload());assert.equal(deletes,0);assert.equal(b.settings.lastUpload,123);}finally{b.close();}});
test('retention trashes only old app backups after size-confirmed upload',async()=>{let bytes=0,verified=false;const trashed=[];const b=service(temp(),async(url,o={})=>{
 if(url.includes('uploadType=resumable')){bytes=Number(o.headers['X-Upload-Content-Length']);return new Response('',{headers:{location:'https://www.googleapis.com/upload/session'}})}
 if(o.method==='PUT')return Response.json({id:'new'});
 if(url.includes('/files/new?')){verified=true;return Response.json({id:'new',size:String(bytes)})}
 if(url.includes('/files?'))return Response.json({files:Array.from({length:10},(_,i)=>({id:'f'+i,name:'backup'}))});
 if(o.method==='PATCH'){assert.equal(verified,true);trashed.push(url);return Response.json({id:'old'})}
 throw new Error('unexpected request');
});b.settings.token=JSON.stringify({access_token:'test',expiresAt:Date.now()+1000000});b.settings.folderId='folder';b.settings.retention=8;try{await b.upload();assert.equal(trashed.length,2);assert.ok(b.settings.lastUpload>0);}finally{b.close();}});

test('USB is optional and missing USB never blocks local daily backup',async()=>{const b=service(temp());b.settings.usbDir=path.join(temp(),'not-connected');try{const saved=await b.make('daily');assert.ok(fs.existsSync(path.join(b.dir,saved.name)));}finally{b.close();}});
test('OAuth uses external browser, PKCE and state, stores protected token only',async()=>{
 let authUrl;const b=new DesktopBackups({dataDir:temp(),backend:{},openExternal:async url=>{authUrl=new URL(url)},seal:text=>Buffer.from(text).toString('base64'),unseal:text=>Buffer.from(text,'base64').toString(),fetchImpl:async(url,options)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.ok(options.body.get('code_verifier'));assert.equal(options.body.get('client_secret'),'test-client-secret');assert.equal(options.body.get('grant_type'),'authorization_code');return Response.json({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600});}});
 try{await b.connect('252526356284-1bnog0kc0gadsclguc8bhp4ls0ln4rn6.apps.googleusercontent.com','test-client-secret');assert.equal(authUrl.hostname,'accounts.google.com');assert.equal(authUrl.searchParams.get('code_challenge_method'),'S256');assert.equal(authUrl.searchParams.get('scope'),'https://www.googleapis.com/auth/drive.file');const redirect=new URL(authUrl.searchParams.get('redirect_uri'));redirect.searchParams.set('state','invalid');redirect.searchParams.set('code','test');assert.equal((await fetch(redirect)).status,400);assert.equal(b.settings.token,undefined);redirect.searchParams.set('state',authUrl.searchParams.get('state'));assert.equal((await fetch(redirect)).status,200);assert.ok(b.settings.token);assert.equal(b.settings.token.includes('test-refresh'),false);assert.equal(b.token().refresh_token,'test-refresh');assert.equal(b.clientSecret(),'test-client-secret');assert.equal(authUrl.searchParams.has('client_secret'),false);assert.equal(fs.readFileSync(b.settingsFile,'utf8').includes('test-client-secret'),false);}finally{b.close();}
});

test('refresh sends the locally protected client secret',async()=>{
 const b=service(temp(),async(url,options)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(options.body.get('client_secret'),'test-client-secret');assert.equal(options.body.get('grant_type'),'refresh_token');return Response.json({access_token:'new-access',expires_in:3600});});
 b.settings.token=JSON.stringify({refresh_token:'test-refresh',expiresAt:0});b.settings.clientId='test-client';b.settings.clientSecret='test-client-secret';
 try{assert.equal(await b.access(),'new-access');assert.equal(b.token().refresh_token,'test-refresh');}finally{b.close();}
});
test('Google error responses never expose provider response details',async()=>{
 const b=service(temp(),async()=>Response.json({error:'invalid_client',error_description:'sensitive-provider-detail'},{status:400}));
 try{await assert.rejects(b.checked('https://oauth2.googleapis.com/token'),e=>e.message==='بيانات ربط Google غير صحيحة؛ راجع المعرّف والرمز السري');}finally{b.close();}
});
test('missing client secret cannot start a Google authorization',async()=>{
 let opened=false;const b=new DesktopBackups({dataDir:temp(),backend:{},openExternal:async()=>{opened=true},seal:x=>x,unseal:x=>x});
 try{await assert.rejects(b.connect('252526356284-1bnog0kc0gadsclguc8bhp4ls0ln4rn6.apps.googleusercontent.com'),/أدخل الرمز السري/);assert.equal(opened,false);}finally{b.close();}
});

test('reset checks the current Drive backup without deleting any cloud file',async()=>{
 let writes=0;const b=service(temp(),async(url,o={})=>{if(o.method&&o.method!=='GET')writes++;return Response.json({id:'confirmed',size:'123',trashed:false,appProperties:{sha256:'checksum'}})});
 b.settings.token=JSON.stringify({access_token:'test',expiresAt:Date.now()+1000000});b.settings.confirmedResetBackup={id:'confirmed',size:123,sha256:'checksum',fingerprint:await b.fingerprint()};
 try{assert.equal((await b.verifyResetBackup()).id,'confirmed');assert.equal(writes,0);fs.mkdirSync(path.join(b.dataDir,'brand'));fs.writeFileSync(path.join(b.dataDir,'brand','new-logo'),'changed');await assert.rejects(b.verifyResetBackup(),/ارفع نسخة/);assert.equal(writes,0);}finally{b.close();}
});
test('offline or trashed Drive backup blocks reset',async()=>{
 const b=service(temp(),async()=>{throw new Error('offline')});b.settings.token=JSON.stringify({access_token:'test',expiresAt:Date.now()+1000000});b.settings.confirmedResetBackup={id:'confirmed',size:123,sha256:'checksum',fingerprint:await b.fingerprint()};
 try{await assert.rejects(b.verifyResetBackup(),/ارفع نسخة/);b.fetch=async()=>Response.json({id:'confirmed',size:'123',trashed:true,appProperties:{sha256:'checksum'}});await assert.rejects(b.verifyResetBackup(),/ارفع نسخة/);}finally{b.close();}
});
