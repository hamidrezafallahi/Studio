// Standalone dashboard smoke: local loopback in a network-none container.
// No API, database, worker, Telegram, owner credentials, or publication.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
const env={...process.env,HOSTNAME:'127.0.0.1',PORT:'4300',STUDIO_API_ORIGIN:'http://127.0.0.1:9',NEXT_TELEMETRY_DISABLED:'1'};
const child=spawn(process.execPath,['apps/dashboard/server.js'],{env,stdio:['ignore','inherit','inherit']});
let spawnError;
const closed=new Promise(resolve=>{
  child.on('error',e=>{spawnError=e;});
  child.once('close',(code,signal)=>resolve({code,signal}));
});
try{
  const until=Date.now()+30000;
  let ok=false;
  while(Date.now()<until){
    if(spawnError||child.exitCode!==null||child.signalCode!==null)throw new Error('Dashboard exited before smoke');
    try{
      const response=await fetch('http://127.0.0.1:4300/login',{signal:AbortSignal.timeout(2000),redirect:'manual'});
      if(response.status===200){
        const body=await response.text();
        assert.match(response.headers.get('content-type')??'',/text\/html/);
        assert.ok(body.length>100);
        ok=true;break;
      }
    }catch(e){if(e instanceof assert.AssertionError)throw e;}
    await sleep(250);
  }
  assert.ok(ok,'Dashboard login did not become ready');
  console.log('Registry dashboard smoke PASS: standalone /login HTTP 200 on isolated loopback');
}finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
  const timer=setTimeout(()=>child.kill('SIGKILL'),3000);
  try{await closed;}finally{clearTimeout(timer);}
}
