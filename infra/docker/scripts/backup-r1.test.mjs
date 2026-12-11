// R1 fault injection uses a real local child and an in-memory daemon double.
// No Docker resources, production secrets, network or external effects in these tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,writeFile,readFile,mkdir,rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createDockerRunner } from './backup-docker.mjs';
import { createRecoveryJournal,readRecoveryJournal,beginStop,recordStopped,failRecovery,stopRecoveryNamespace } from './backup-recovery-journal.mjs';

const project='studio-t04-restore-'+'a'.repeat(32), id='b'.repeat(64), pin='c'.repeat(64);
async function root(t){
  const p=await mkdtemp(join(tmpdir(),'studio-r1-'));
  t.after(()=>rm(p,{recursive:true,force:true}));return p;
}
// A stubborn fake CLI ignores SIGTERM; SIGKILL and close must be observed.
async function longCommand(t,signal,timeoutMs){
  const p=await root(t),pidPath=join(p,'pid'),script=join(p,'docker.mjs');
  await writeFile(script,"import {writeFileSync} from 'node:fs'; process.on('SIGTERM',()=>{}); writeFileSync(process.argv[2],String(process.pid)); setInterval(()=>{},1000);");
  let uncertain=0;
  const docker=createDockerRunner(signal,{timeoutMs,command:process.execPath,prefix:[script,pidPath],onUncertain:()=>uncertain++});
  return {docker,pidPath,uncertain:()=>uncertain};
}
async function waitPid(path){
  for(let i=0;i<100;i++){try{return Number(await readFile(path,'utf8'));}catch{}await sleep(10);}
  throw new Error('Fault process did not start');
}
test('RR01 long Docker command abort waits until actual local process exits; cleanup independent',async t=>{
  const c=new AbortController(),f=await longCommand(t,c.signal,10000);
  const p=f.docker(['start',id]);p.catch(()=>undefined);
  const pid=await waitPid(f.pidPath);c.abort();
  await assert.rejects(p,/deadline\/abort/);
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
  assert.equal(f.uncertain(),1);
  await assert.rejects(f.docker(['create']),/abort/i);
  const cleanup=createDockerRunner(AbortSignal.timeout(2000),{command:process.execPath,prefix:['-e','console.log("cleanup")','--']});
  assert.equal(await cleanup(['ps']),'cleanup');
});
test('RR01 local command timeout force-kills stubborn child, not only rejects promise',async t=>{
  const f=await longCommand(t,AbortSignal.timeout(10000),1000);
  const p=f.docker(['create']);p.catch(()=>undefined);
  const pid=await waitPid(f.pidPath);
  await assert.rejects(p,/deadline\/abort/);
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
  assert.equal(f.uncertain(),1);
});
test('RR01 streaming child cancellation waits for close',async t=>{
  const c=new AbortController(),f=await longCommand(t,c.signal,10000);
  const p=f.docker.launch(['run'],{stream:true});
  const pid=await waitPid(f.pidPath);c.abort();
  await assert.rejects(p.done,/deadline\/abort/);await p.closed;
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
});
// Model the daemon independently of its CLI: a failed/expired request can
// materialize a resource later. The same production cleanup path is exercised.
function daemon({visible=false,running=false,stopFault=false,late=false,nameMismatch=false}={}){
  const calls=[];let scans=0;
  const docker=async args=>{
    calls.push(args);
    if(args[0]==='ps'){
      if(args.includes('{{.ID}} {{.Names}}'))return visible?id+' '+project+'-postgres':'';
      if(args.includes('-aq')){scans++;if(late&&scans===2)visible=true;return visible&&!nameMismatch?id:'';}
      return visible&&running?id:'';
    }
    if(args[0]==='inspect')return JSON.stringify({name:'/'+project+'-postgres',label:project,network:'none',restart:'no',status:running?'running':'exited',running,ports:{}});
    if(args[0]==='stop'){running=false;if(stopFault)throw new Error('simulated stop response lost');return id;}
    throw new Error('unexpected daemon call');
  };
  return {docker,calls,show(){visible=true;running=true;}};
}
for(const op of ['create','start']){
  for(const kind of ['timeout','nonzero']){
    test('RR02 '+op+' '+kind+' leaves sticky uncertainty even after clean rescan',async t=>{
      const path=await root(t),journal=await createRecoveryJournal(path,project,pin);
      let uncertain=false;
      const c=new AbortController();
      const script=kind==='timeout'?'setInterval(()=>{},1000)':'process.exit(1)';
      const main=createDockerRunner(c.signal,{timeoutMs:100,command:process.execPath,prefix:['-e',script,'--'],onUncertain:()=>uncertain=true});
      await assert.rejects(main([op,id]));assert.equal(uncertain,true);
      const d=daemon({visible:op==='start',running:op==='start'});
      const error=await failRecovery({docker:d.docker,project,journal,uncertain,reason:'synthetic '+op+' '+kind});
      assert.match(error.message,/NOT verified.*QUARANTINE_UNCERTAIN/);
      const before=await readRecoveryJournal(path,project);assert.equal(before.state,'QUARANTINE_UNCERTAIN');
      // Delayed daemon request becomes visible after the first cleanup.
      d.show();
      const pending=await beginStop(path,before);
      await stopRecoveryNamespace(d.docker,project);
      assert.equal(await recordStopped(path,pending,true,{priorState:before.state}),'QUARANTINE_UNCERTAIN');
      assert.ok(d.calls.every(a=>!(a[0]==='volume'&&a[1]==='rm')));
    });
  }
}
test('RR02 stop timeout/nonzero remains unverified despite stopped observation',async t=>{
  const path=await root(t),journal=await createRecoveryJournal(path,project,pin);
  const d=daemon({visible:true,running:true,stopFault:true});
  const e=await failRecovery({docker:d.docker,project,journal,reason:'synthetic stop timeout'});
  assert.match(e.message,/NOT verified.*QUARANTINE_STOP_FAILED/);
  assert.equal((await readRecoveryJournal(path,project)).state,'QUARANTINE_STOP_FAILED');
  assert.ok(d.calls.filter(a=>a.includes('-aq')).length>=2);
});
test('RR02 late namespace resource and name/label mismatch cannot be certified',async()=>{
  for(const d of [daemon({late:true}),daemon({visible:true,nameMismatch:true})]){
    await assert.rejects(stopRecoveryNamespace(d.docker,project),/uncertain|mismatch/);
    assert.ok(!d.calls.some(a=>a[0]==='stop'));
  }
});
test('RR02 crash before stop completion leaves durable STOP_IN_PROGRESS and cannot certify later scan',async t=>{
  const path=await root(t),journal=await createRecoveryJournal(path,project,pin);
  await journal.set('RESTORE_VERIFIED');
  const verified=await readRecoveryJournal(path,project);
  await beginStop(path,verified);
  const interrupted=await readRecoveryJournal(path,project);
  assert.equal(interrupted.state,'QUARANTINE_STOP_IN_PROGRESS');
  const pending=await beginStop(path,interrupted);
  assert.equal(await recordStopped(path,pending,true,{priorState:interrupted.state}),'QUARANTINE_UNCERTAIN');
});
test('RR02 journal write failure before resources and after cleanup is explicit',async t=>{
  const path=await root(t);
  await mkdir(join(path,project+'.json'));
  await assert.rejects(createRecoveryJournal(path,project,pin),/journal write failed/);
  await rm(join(path,project+'.json'),{recursive:true});
  const journal=await createRecoveryJournal(path,project,pin);
  // Deterministic filesystem fault, not chmod (runner could be privileged).
  await rename(journal.path,journal.path+'.saved');await mkdir(journal.path);
  await assert.rejects(journal.set('RESTORE_VERIFIED'),/journal write failed/);
  const e=await failRecovery({docker:daemon().docker,project,journal,reason:'synthetic journal failure'});
  assert.match(e.message,/NOT verified.*JOURNAL_WRITE_FAILED/);
});

for(const kind of ['timeout','nonzero']){
  test('RR02 actual local Stop '+kind+' is ambiguous even if daemon reports exited afterwards',async t=>{
    const path=await root(t),journal=await createRecoveryJournal(path,project,pin);
    const d=daemon({visible:true,running:true});
    const cmd=kind==='timeout'?'setInterval(()=>{},1000)':'process.exit(1)';
    let uncertain=false;
    const stop=createDockerRunner(AbortSignal.timeout(3000),{timeoutMs:100,command:process.execPath,prefix:['-e',cmd,'--'],onUncertain:()=>uncertain=true});
    // The daemon state and client response are deliberately independent.
    const docker=async args=>{
      if(args[0]==='stop'){await d.docker(args);return stop(args);}
      return d.docker(args);
    };
    const e=await failRecovery({docker,project,journal,reason:'synthetic lost stop response'});
    assert.equal(uncertain,true);
    assert.match(e.message,/NOT verified.*QUARANTINE_STOP_FAILED/);
    assert.equal((await readRecoveryJournal(path,project)).state,'QUARANTINE_STOP_FAILED');
    assert.ok(d.calls.filter(a=>a.includes('-aq')).length>=2);
  });
}
test('RR02 transient journal failure is still reported after a successful final write',async t=>{
  const path=await root(t),real=await createRecoveryJournal(path,project,pin);
  let count=0;
  const journal={set:async state=>{if(++count===1)throw new Error('injected journal fsync fault');await real.set(state);}};
  const e=await failRecovery({docker:daemon().docker,project,journal,reason:'synthetic journal fsync fault'});
  assert.match(e.message,/NOT verified.*JOURNAL_WRITE_FAILED/);
  assert.equal((await readRecoveryJournal(path,project)).state,'QUARANTINE_UNCERTAIN');
});
