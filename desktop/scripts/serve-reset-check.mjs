// Integration-test server only; Google transport is simulated, the app/database are real.
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
const stage=path.resolve(process.argv[2]),dataDir=path.resolve(process.argv[3]);
const preferences=path.join(dataDir,'backup-preferences.json');
if(!fs.existsSync(preferences))fs.writeFileSync(preferences,JSON.stringify({token:JSON.stringify({access_token:'integration-only',expiresAt:Date.now()+3600000}),folderId:'integration-folder',weekly:false,retention:8}));
let metadata,bytes;
const fetchImpl=async(url,options={})=>{
  if(url.includes('uploadType=resumable')){metadata=JSON.parse(options.body);return new Response('',{headers:{location:'https://www.googleapis.com/upload/integration'}});}
  if(options.method==='PUT'){bytes=Buffer.from(options.body);return Response.json({id:'integration-upload'});}
  if(url.includes('/files/integration-upload?'))return Response.json({id:'integration-upload',size:String(bytes.length),trashed:false,appProperties:{sha256:crypto.createHash('sha256').update(bytes).digest('hex')}});
  if(url.includes('/files?'))return Response.json({files:[]});
  throw new Error('Unexpected Google request in integration check');
};
const {startAppServer}=await import(pathToFileURL(path.join(stage,'app-server.mjs')).href);
const server=await startAppServer({appDir:stage,dataDir,port:47821,desktopOptions:{fetchImpl,seal:x=>x,unseal:x=>x}});
console.log('ready '+server.url);
const stop=async()=>{await server.close();process.exit(0);};
process.on('SIGTERM',stop);process.on('SIGINT',stop);
