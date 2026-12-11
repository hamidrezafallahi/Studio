// Durable non-secret recovery state, separate from backup completion.
// Never resume app services or delete volumes. Linux private workspace only.
import { open,rename,rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { privateRoot } from './backup-private-root.mjs';
import { readStable } from './backup-stable-file.mjs';
export const recoveryName=/^studio-t04-restore-[a-f0-9]{32}$/;
const states=new Set(['RECOVERY_IN_PROGRESS','RESTORE_VERIFIED','QUARANTINED_FAILED','QUARANTINE_STOP_FAILED','QUARANTINED_STOPPED']);
async function flushDir(root){
  const h=await open(root,'r');try{await h.sync();}finally{await h.close();}
}
async function writeState(root,path,record,exclusive=false){
  const target=exclusive?path:join(root,record.project+'.'+randomUUID()+'.partial');
  const fd=await open(target,'wx',0o600);
  try{await fd.writeFile(JSON.stringify(record));await fd.sync();}finally{await fd.close();}
  try{if(!exclusive)await rename(target,path);await flushDir(root);}
  finally{if(!exclusive)await rm(target,{force:true}).catch(()=>undefined);}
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
    record={...record,state,verification:state==='RESTORE_VERIFIED'?'STRUCTURAL_RESTORE_VERIFIED':
      state==='QUARANTINED_STOPPED'?record.verification:'UNVERIFIED',updated_at:new Date().toISOString()};
    await writeState(root,path,record);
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
export async function recordStopped(root,record,stopped){
  root=await privateRoot(root);
  const path=join(root,record.project+'.json');
  const current=await readRecoveryJournal(root,record.project);
  if(JSON.stringify(current)!==JSON.stringify(record))throw new Error('Recovery journal changed; exclusive incident handling required');
  await writeState(root,path,{...current,state:stopped?'QUARANTINED_STOPPED':'QUARANTINE_STOP_FAILED',updated_at:new Date().toISOString()});
}
// Only stop containers belonging to this journal. Verify exact labels/names
// and isolation before acting; all volumes and journal evidence are retained.
export async function stopRecoveryNamespace(docker,project){
  if(!recoveryName.test(project))throw new Error('Invalid recovery namespace');
  const label='studio.recovery.id='+project;
  const ids=(await docker(['ps','-aq','--no-trunc','--filter','label='+label])).split(/\s+/).filter(Boolean);
  const permitted=new Set(['postgres','assets-import','assets-verify','capacity','chown'].map(s=>'/'+project+'-'+s));
  for(const id of ids){
    if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Unexpected recovery container ID');
    const data=JSON.parse(await docker(['inspect','--format','{"name":{{json .Name}},"label":{{json (index .Config.Labels "studio.recovery.id")}},"network":{{json .HostConfig.NetworkMode}},"restart":{{json .HostConfig.RestartPolicy.Name}}}',id]));
    if(data.label!==project||!permitted.has(data.name)||data.network!=='none'||!['no',''].includes(data.restart))
      throw new Error('Unexpected recovery namespace resource; manual incident handling required');
  }
  for(const id of ids){
    if(await docker(['inspect','--format','{{.State.Running}}',id])==='true')
      await docker(['stop','--time','10',id]);
  }
  const remaining=await docker(['ps','-q','--filter','label='+label]);
  if(remaining)throw new Error('Recovery namespace still running');
  return ids.length;
}
