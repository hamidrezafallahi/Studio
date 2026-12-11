// Durable non-secret recovery state, separate from backup completion.
// Never resume app services or delete volumes. Linux private workspace only.
import { open,rename,rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { privateRoot } from './backup-private-root.mjs';
import { readStable } from './backup-stable-file.mjs';
export const recoveryName=/^studio-t04-restore-[a-f0-9]{32}$/;
const states=new Set(['RECOVERY_IN_PROGRESS','RESTORE_VERIFIED','QUARANTINED_FAILED','QUARANTINE_STOP_FAILED','QUARANTINED_STOPPED','QUARANTINE_UNCERTAIN','QUARANTINE_STOP_IN_PROGRESS']);
async function flushDir(root){
  const h=await open(root,'r');try{await h.sync();}finally{await h.close();}
}
async function persistState(root,path,record,exclusive=false){
  const target=exclusive?path:join(root,record.project+'.'+randomUUID()+'.partial');
  const fd=await open(target,'wx',0o600);
  try{await fd.writeFile(JSON.stringify(record));await fd.sync();}finally{await fd.close();}
  try{if(!exclusive)await rename(target,path);await flushDir(root);}
  finally{if(!exclusive)await rm(target,{force:true}).catch(()=>undefined);}
}
async function writeState(root,path,record,exclusive=false){
  try{await persistState(root,path,record,exclusive);}
  catch{throw new Error('Recovery journal write failed: '+record.project+'; durable state not confirmed');}
}
export async function createRecoveryJournal(root,project,inventoryPin){
  root=await privateRoot(root);
  if(!recoveryName.test(project)||!/^[a-f0-9]{64}$/.test(inventoryPin))throw new Error('Invalid recovery journal identity');
  const path=join(root,project+'.json');
  const base={version:1,project,inventory_sha256:inventoryPin};
  let record={...base,state:'RECOVERY_IN_PROGRESS',verification:'UNVERIFIED',updated_at:new Date().toISOString()};
  await writeState(root,path,record,true);
  return {path,async set(state){
    if(!states.has(state))throw new Error('Invalid recovery journal state');
    const next={...record,state,verification:state==='RESTORE_VERIFIED'?'STRUCTURAL_RESTORE_VERIFIED':
      state==='QUARANTINED_STOPPED'?record.verification:'UNVERIFIED',updated_at:new Date().toISOString()};
    await writeState(root,path,next);
    record=next;
  }};
}
export async function readRecoveryJournal(root,project){
  if(!recoveryName.test(project))throw new Error('Invalid recovery namespace');
  root=await privateRoot(root);
  const rec=JSON.parse((await readStable(join(root,project+'.json'),4096n,{privateFile:true})).toString('utf8'));
  if(!rec||Object.keys(rec).length!==6||rec.version!==1||rec.project!==project||!/^[a-f0-9]{64}$/.test(rec.inventory_sha256)||!states.has(rec.state)
    ||!['UNVERIFIED','STRUCTURAL_RESTORE_VERIFIED'].includes(rec.verification)||typeof rec.updated_at!=='string'||!Number.isFinite(Date.parse(rec.updated_at)))
    throw new Error('Invalid recovery journal');
  return rec;
}
export async function beginStop(root,record){
  root=await privateRoot(root);
  const current=await readRecoveryJournal(root,record.project);
  if(JSON.stringify(current)!==JSON.stringify(record))throw new Error('Recovery journal changed; exclusive incident handling required');
  const pending={...current,state:'QUARANTINE_STOP_IN_PROGRESS',updated_at:new Date().toISOString()};
  await writeState(root,join(root,record.project+'.json'),pending);
  return pending;
}
export async function recordStopped(root,record,stopped,{priorState}={}){
  root=await privateRoot(root);
  const path=join(root,record.project+'.json');
  const current=await readRecoveryJournal(root,record.project);
  if(JSON.stringify(current)!==JSON.stringify(record))throw new Error('Recovery journal changed; exclusive incident handling required');
  const known=['RESTORE_VERIFIED','QUARANTINED_FAILED','QUARANTINED_STOPPED'];
  const uncertain=!known.includes(current.state==='QUARANTINE_STOP_IN_PROGRESS'?priorState:current.state);
  const state=!stopped?'QUARANTINE_STOP_FAILED':uncertain?'QUARANTINE_UNCERTAIN':'QUARANTINED_STOPPED';
  await writeState(root,path,{...current,state,updated_at:new Date().toISOString()});
  return state;
}
// Cross-check full namespace names and labels, then re-enumerate after stopping.
// A clean scan is only a point-in-time observation, not proof of no pending daemon RPC.
export async function inspectRecoveryNamespace(docker,project){
  if(!recoveryName.test(project))throw new Error('Invalid recovery namespace');
  const label='studio.recovery.id='+project;
  const ids=(await docker(['ps','-aq','--no-trunc','--filter','label='+label])).split(/\s+/).filter(Boolean).sort();
  const named=(await docker(['ps','-a','--no-trunc','--format','{{.ID}} {{.Names}}'])).split('\n').filter(Boolean)
    .map(l=>l.trim().split(/\s+/)).filter(([,name])=>name===project||name?.startsWith(project+'-')).map(([id])=>id).sort();
  if(JSON.stringify(ids)!==JSON.stringify(named))throw new Error('Unexpected recovery namespace name/label mismatch');
  const permitted=new Set(['postgres','assets-import','assets-verify','capacity','chown'].map(s=>'/'+project+'-'+s));
  const result=[];
  for(const id of ids){
    if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Unexpected recovery container ID');
    const data=JSON.parse(await docker(['inspect','--format','{"name":{{json .Name}},"label":{{json (index .Config.Labels "studio.recovery.id")}},"network":{{json .HostConfig.NetworkMode}},"restart":{{json .HostConfig.RestartPolicy.Name}},"status":{{json .State.Status}},"running":{{json .State.Running}},"ports":{{json .HostConfig.PortBindings}}}',id]));
    if(data.label!==project||!permitted.has(data.name)||data.network!=='none'||!['no',''].includes(data.restart)||typeof data.running!=='boolean'||(data.ports&&Object.keys(data.ports).length))
      throw new Error('Unexpected recovery namespace resource; manual incident handling required');
    result.push({id,...data});
  }
  return result;
}
export async function stopRecoveryNamespace(docker,project){
  const before=await inspectRecoveryNamespace(docker,project);
  let failed=false;
  for(const {id,status,running} of before){
    if(running||!['created','exited'].includes(status)){
      try{await docker(['stop','--time','10',id]);}catch{failed=true;}
    }
  }
  // Recheck even if stop failed; a newly appeared resource or uncertainty is fatal.
  const after=await inspectRecoveryNamespace(docker,project);
  if(after.some(c=>c.running||!['created','exited'].includes(c.status)||!before.some(b=>b.id===c.id))||failed)
    throw new Error('Recovery namespace stop not verified; daemon outcome uncertain');
  if(await docker(['ps','-q','--filter','label=studio.recovery.id='+project]))
    throw new Error('Recovery namespace still running');
  return before.length;
}
export async function failRecovery({docker,project,journal,uncertain=false,reason}){
  let stopped=false,writeFailed=false;
  try{await journal.set('QUARANTINE_STOP_IN_PROGRESS');}catch{writeFailed=true;}
  try{await stopRecoveryNamespace(docker,project);stopped=true;}catch{}
  const state=!stopped?'QUARANTINE_STOP_FAILED':uncertain||writeFailed?'QUARANTINE_UNCERTAIN':'QUARANTINED_FAILED';
  try{await journal.set(state);}catch{writeFailed=true;}
  const definite=stopped&&!uncertain&&!writeFailed;
  return new Error('Recovery failed; isolated namespace retained for inspection: '+project+' ('+reason+'; quarantine stop '+(definite?'verified':'NOT verified — manual incident handling required')+'; '+(writeFailed?'attempted_state=':'')+state+(writeFailed?'; JOURNAL_WRITE_FAILED — durable state not confirmed':'')+')');
}
