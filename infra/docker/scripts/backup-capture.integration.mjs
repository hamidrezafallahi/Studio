// Real Docker/PG18 capture/restore test. CI or explicit owner synthetic drill only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, mkdir, readdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Readable } from 'node:stream';
import { writeEncryptedBackup } from './backup-encrypted.mjs';
import { inventoryCandidate,digest } from './backup-trust.mjs';
import { backupStaging } from './backup-staging.mjs';
import { verifyManifest } from './backup-manifest.mjs';
import { createDockerRunner } from './backup-docker.mjs';
import { startFence,TABLES_SQL } from './backup-fence.mjs';
import { readRecoveryJournal } from './backup-recovery-journal.mjs';
import { restoreDisposable,stopInterruptedRecovery } from './backup-restore-disposable.mjs';
import { seedStudio, verifyStudio } from './backup-studio-fixture.integration.mjs';

const docker = (args, options={}) => execFileSync('docker',
  ['create','run'].includes(args[0])&&!args.includes('--pull=never')?[args[0],'--pull=never',...args.slice(1)]:args,
  {stdio:['pipe','pipe','pipe'],timeout:120000,...options});
const query = (pg, sql, db='studio') => docker(['exec','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d',db,'-At','-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8'}).trim();

test('full Studio PG18 schema, Vault, Assets, quiescence gates and isolated restore/job safety',{timeout:480000},async t=>{
  const ownerDrill=process.env.STUDIO_T04_DISPOSABLE_DRILL==='1';
  const ci=!ownerDrill&&process.env.GITHUB_ACTIONS==='true'&&process.env.CI==='true';
  assert.ok(ownerDrill||ci,'explicit owner disposable drill or GitHub Actions required');
  assert.ok(!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT,'Docker endpoint overrides are forbidden');
  const endpoint=JSON.parse(docker(['context','inspect','--format','{{json .Endpoints.docker.Host}}'],{encoding:'utf8'}));
  assert.match(endpoint,/^(?:unix:\/\/|npipe:\/\/)/,'local Docker required');
  const project='studio-t04-backup-test-'+randomBytes(6).toString('hex');
  const volume=project+'_assets';
  const pgVolume=project+'_pgdata';
  const pg=project+'-postgres';
  const root=await mkdtemp(join(tmpdir(),'studio-capture-ci-'));
  const out=join(root,'backup'); await mkdir(out,{mode:0o700});
  const identity=join(root,'identity');
  const owned=[];
  const ownedVolumes=[];
  t.after(async()=>{
    for(const name of owned.reverse()){
      try{
        const owner=docker(['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',name],{encoding:'utf8'}).trim();
        if(owner===project)docker(ci?['rm','-f',name]:['stop','--time','20',name]);
      }catch{}
    }
    if(ownerDrill)console.log('Synthetic source namespace retained (no volume deletion): '+project);
    await rm(root,{recursive:true,force:true});
  });
  const label=['--label','com.docker.compose.project='+project];
  const create=(name,args)=>{
    docker(['create','--name',name,...label,...args]);
    owned.push(name);
  };
  if(ci){
    const pinned='postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328';
    docker(['pull',pinned]);docker(['tag',pinned,'postgres:18']);
    const digests=JSON.parse(docker(['image','inspect','--format','{{json .RepoDigests}}','postgres:18'],{encoding:'utf8'}).trim());
    assert.ok(digests.includes(pinned),'CI must use pinned PostgreSQL digest');
    console.log('CI postgres image: '+JSON.stringify(digests));
  }else docker(['image','inspect','postgres:18']); // never pull during owner drill
  const existingVolumes=docker(['volume','ls','--format','{{.Name}}'],{encoding:'utf8'}).split(/\s+/);
  const existingNames=docker(['ps','-a','--format','{{.Names}}'],{encoding:'utf8'}).split(/\s+/);
  assert.ok(!existingVolumes.includes(volume)&&!existingVolumes.includes(pgVolume));
  assert.ok(!existingNames.some(n=>n.startsWith(project+'-')));
  for(const v of [volume,pgVolume]){
    docker(['volume','create',...label,v]);ownedVolumes.push(v);
  }
  const mount=['--mount','type=volume,source='+volume+',target=/var/lib/studio/assets'];
  create(pg,['--label','com.docker.compose.service=postgres','--network','none',
    '--mount','type=volume,source='+pgVolume+',target=/var/lib/postgresql',
    '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18','-c','max_prepared_transactions=2']);
  docker(['start',pg]);
  for(let i=0;i<60;i++){
    try { if(query(pg,'SELECT 1','postgres')==='1' && docker(['exec',pg,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'}).includes('accepting connections')) break; }
    catch {}
    if(i===59) throw new Error('PG18 did not become ready');
    await sleep(1000);
  }
  const fixture=await seedStudio({docker,query,pg,root,mount});
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec',
    'printf "synthetic asset marker" >/var/lib/studio/assets/fixture.txt; chmod 755 /var/lib/studio/assets; chmod 644 /var/lib/studio/assets/fixture.txt']);
  for(const service of ['api','worker']){
    const name=project+'-'+service;
    create(name,['--label','com.docker.compose.service='+service,'--network','none',...mount,'--entrypoint','/bin/true','postgres:18']);
    docker(['start','-a',name]);
  }
  execFileSync('age-keygen',['-o',identity],{stdio:['ignore','ignore','pipe']});
  const recipient=execFileSync('age-keygen',['-y',identity],{encoding:'utf8'}).trim();
  const recipientPin=digest(recipient);
  const options={project,root:out,recipient,recipientPin,custodyId:'synthetic',sourceCommit:'a'.repeat(40)};
  await assert.rejects(backupStaging({...options,recipientPin:'0'.repeat(64)}),/approved fingerprint/);
  // RR01: a real long-running Docker exec on the isolated synthetic PG.
  // Local CLI close and daemon/backend completion are separate assertions.
  const controller=new AbortController();
  const appName=project+'-r1-cancel';
  let daemonUncertain=false;
  const main=createDockerRunner(controller.signal,{onUncertain:()=>{daemonUncertain=true;}});
  const cleanup=createDockerRunner(AbortSignal.timeout(30000),{timeoutMs:10000});
  const live=main.launch(['exec','--env','PGAPPNAME='+appName,'--user','postgres',pg,'psql','-X','-w','-U','postgres','-d','studio','-c','SELECT pg_sleep(60)'],{stream:true});
  try{
    let observed=false;
    for(let i=0;i<50;i++){
      if(query(pg,"SELECT count(*) FROM pg_stat_activity WHERE application_name='"+appName+"'")==='1'){observed=true;break;}
      await sleep(100);
    }
    assert.ok(observed,'synthetic Docker backend actually running');
    controller.abort();
    await assert.rejects(live.done,/deadline\/abort/);await live.closed;
    assert.throws(()=>process.kill(live.child.pid,0),{code:'ESRCH'});
    assert.ok(daemonUncertain,'client close cannot settle Docker daemon');
  }finally{
    controller.abort();await live.closed;
    await cleanup(['exec','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d','studio','-At','-v','ON_ERROR_STOP=1','-c',"SELECT pg_terminate_backend(pid,5000) FROM pg_stat_activity WHERE application_name='"+appName+"'"]);
    assert.equal(query(pg,"SELECT count(*) FROM pg_stat_activity WHERE application_name='"+appName+"'"),'0');
  }
  console.log('RR01 live Docker exec cancelled, CLI exited; separate synthetic backend cleanup verified');
  // Running project service must block even if it is not API/worker.
  const blocker=project+'-blocker';
  create(blocker,['--label','com.docker.compose.service=unexpected','--network','none','--entrypoint','/bin/sleep','postgres:18','120']);
  docker(['start',blocker]);
  await assert.rejects(backupStaging(options),/stopped cleanly/);
  docker(['rm','-f',blocker]); owned.splice(owned.indexOf(blocker),1);
  // A different process connected to studio must block the capture.
  const session=spawn('docker',['exec','-e','PGAPPNAME=studio-t04-test-blocker','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d','studio','-c','SELECT pg_sleep(60)'],{stdio:'ignore'});
  const sessionDone=new Promise((resolve,reject)=>{session.once('close',resolve);session.once('error',reject);});
  try {
    let ready=false;
    for(let i=0;i<30;i++){
      if(query(pg,"SELECT count(*) FROM pg_stat_activity WHERE application_name='studio-t04-test-blocker'")==='1'){ready=true;break;}
      await sleep(200);
    }
    assert.ok(ready);
    await assert.rejects(backupStaging(options),/other sessions/);
  } finally {
    query(pg,"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='studio-t04-test-blocker'");
    await sessionDone;
  }
  assert.deepEqual(await readdir(out),[]);
  // No active backend is required for a prepared transaction to remain pending.
  query(pg,"BEGIN; SELECT 1; PREPARE TRANSACTION 't04_synthetic_prepared'");
  try{await assert.rejects(backupStaging(options),/Prepared transactions/);}
  finally{query(pg,"ROLLBACK PREPARED 't04_synthetic_prepared'");}
  assert.deepEqual(await readdir(out),[]);
  const fence=await startFence(pg,JSON.parse(query(pg,TABLES_SQL)));
  try{
    assert.throws(()=>query(pg,"SET lock_timeout='500ms'; UPDATE workspaces SET name=name"));
    await assert.rejects(startFence(pg,JSON.parse(query(pg,TABLES_SQL))),/Another maintenance fence/);
    await fence.check();
  }finally{await fence.close();}
  assert.equal(query(pg,"SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()"),'0');
  // Reject symlink inside the source asset volume, not merely the bundle payload.
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','ln -s fixture.txt /var/lib/studio/assets/link']);
  await assert.rejects(backupStaging(options));
  assert.deepEqual(await readdir(out),[]);
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','rm /var/lib/studio/assets/link']);
  // A structurally unsafe archive must never receive COMPLETE, even if tar succeeds.
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','touch "/var/lib/studio/assets/unsafe name"']);
  await assert.rejects(backupStaging(options),/Unsafe USTAR path/);
  assert.deepEqual(await readdir(out),[]);
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','rm "/var/lib/studio/assets/unsafe name"']);
  // A malformed/dangling JSON asset reference is rejected even though all files exist.
  query(pg,"INSERT INTO content_revisions(workspace_id,brand_id,content_id,revision,text,asset_ids,qa_result,hash,generator,created_by) SELECT workspace_id,brand_id,content_id,999,'synthetic invalid reference','[\"00000000-0000-0000-0000-000000000001\"]'::jsonb,qa_result,hash,generator,created_by FROM content_revisions LIMIT 1");
  try{await assert.rejects(backupStaging(options),/Dangling or inconsistent asset reference/);}
  finally{query(pg,'BEGIN; ALTER TABLE content_revisions DISABLE TRIGGER content_revisions_immutable; DELETE FROM content_revisions WHERE revision=999; ALTER TABLE content_revisions ENABLE TRIGGER content_revisions_immutable; COMMIT;');}
  assert.deepEqual(await readdir(out),[]);
  // Missing file or same-size wrong content must fail before COMPLETE.
  const key=fixture.asset.storage_key;
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','mv "/var/lib/studio/assets/$1" "/var/lib/studio/assets/$1.old"','sh',key]);
  try{await assert.rejects(backupStaging(options),/Missing referenced asset/);}
  finally{docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','mv "/var/lib/studio/assets/$1.old" "/var/lib/studio/assets/$1"','sh',key]);}
  assert.deepEqual(await readdir(out),[]);
  docker(['run','--rm','-i','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','cat >"/var/lib/studio/assets/$1"','sh',key],{input:Buffer.alloc(fixture.bytes.length,65)});
  try{await assert.rejects(backupStaging(options),/Asset checksum or byte size mismatch/);}
  finally{docker(['run','--rm','-i','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','cat >"/var/lib/studio/assets/$1"','sh',key],{input:fixture.bytes});}
  assert.deepEqual(await readdir(out),[]);
  // The actual source migration checksums and enabled receipt trigger are gates.
  query(pg,"UPDATE schema_migrations SET checksum=repeat('0',64) WHERE version='0008'");
  try{await assert.rejects(backupStaging(options),/migration history differs/);}
  finally{query(pg,"UPDATE schema_migrations SET checksum='"+fixture.migrations.at(-1).checksum+"' WHERE version='0008'");}
  query(pg,'ALTER TABLE action_intents DISABLE TRIGGER action_intents_receipt_write_once');
  try{await assert.rejects(backupStaging(options),/write-once trigger missing or disabled/);}
  finally{query(pg,'ALTER TABLE action_intents ENABLE TRIGGER action_intents_receipt_write_once');}
  assert.deepEqual(await readdir(out),[]);
  const captureStarted=Date.now();
  const dir=await backupStaging(options);
  console.log('Synthetic capture ms: '+(Date.now()-captureStarted));
  const decrypt=name=>execFileSync('age',['-d','-i',identity,join(dir,name+'.age')],{maxBuffer:16*1024*1024});
  const envelope=JSON.parse(decrypt('manifest.json'));
  assert.equal(envelope.manifest.metadata.schema_version,'0008');
  assert.equal(envelope.capture.source_project,project);
  assert.match(envelope.capture.runtime_image_id,/^sha256:[a-f0-9]{64}$/);
  const dump=decrypt('database.dump'), assets=decrypt('assets.tar');
  const plain=join(root,'synthetic-plain'); await mkdir(plain);
  await writeFile(join(plain,'database.dump'),dump);
  await writeFile(join(plain,'assets.tar'),assets);
  await verifyManifest(plain,envelope.manifest,{source_commit:options.sourceCommit,schema_version:'0008'});
  const toc=docker(['exec','-i','--user','postgres',pg,'pg_restore','--list'],{input:dump,encoding:'utf8'});
  assert.match(toc,/secret_vault/);
  const text=docker(['run','--rm','-i','--network','none','--entrypoint','/bin/tar','postgres:18','-xOf','-','./fixture.txt'],{input:assets,encoding:'utf8'});
  assert.equal(text,'synthetic asset marker');
  assert.deepEqual((await readdir(dir)).sort(),['COMPLETE','assets.tar.age','database.dump.age','manifest.json.age']);
  // Restore verified data into a completely different, network-none namespace.
  const workspaceRoot=join(root,'restore-work'); await mkdir(workspaceRoot,{mode:0o700});
  const manifestSha256=createHash('sha256').update(await readFile(join(dir,'manifest.json.age'))).digest('hex');
  const recoveryOptions=async bundle=>{
    const {record:inventory,pin:inventoryPin}=await inventoryCandidate(bundle,{sourceCommit:options.sourceCommit,schemaVersion:'0008',recipientPin,custodyId:'synthetic'});
    return {bundle,identity,workspaceRoot,inventory,inventoryPin,recipientPin,manifestSha256:inventory.manifest_sha256,sourceCommit:options.sourceCommit,schemaVersion:'0008'};
  };
  const restoreStarted=Date.now();
  const restored=await restoreDisposable(await recoveryOptions(dir));
  console.log('Synthetic restore ms: '+(Date.now()-restoreStarted));
  t.after(()=>{
    try{
      const owner=docker(['inspect','--format','{{index .Config.Labels "studio.recovery.id"}}',restored.postgresContainer],{encoding:'utf8'}).trim();
      if(owner===restored.project)docker(ci?['rm','-f',restored.postgresContainer]:['stop','--time','20',restored.postgresContainer]);
    }catch{}
    if(ownerDrill)console.log('Synthetic recovery namespace retained (no volume deletion): '+restored.project);
  });
  assert.equal(restored.status,'quarantined');
  assert.equal(restored.verification,'RESTORE_VERIFIED');
  assert.equal(restored.assetIntegrity.referenced,1);
  assert.equal((await readRecoveryJournal(workspaceRoot,restored.project)).state,'RESTORE_VERIFIED');
  assert.equal(query(restored.postgresContainer,"SELECT count(*) FROM pg_roles WHERE rolname='studio_recovery_import'",'postgres'),'0');
  assert.notEqual(restored.assetsVolume,volume);
  await verifyStudio({docker,query,source:pg,restored,fixture});
  assert.equal(query(restored.postgresContainer,"SELECT count(*) FROM pg_roles WHERE rolname IN ('studio_app','studio_migrator') AND NOT rolcanlogin"),'2');
  assert.equal(docker(['inspect','--format','{{.HostConfig.NetworkMode}}',restored.postgresContainer],{encoding:'utf8'}).trim(),'none');
  assert.equal(docker(['port',restored.postgresContainer],{encoding:'utf8'}).trim(),'');
  assert.equal(docker(['ps','-aq','--no-trunc','--filter','label=studio.recovery.id='+restored.project],{encoding:'utf8'}).trim(),restored.postgresContainer);
  const restoredText=docker(['run','--rm','--network','none','--read-only','--user','1000:1000','--mount',
    'type=volume,source='+restored.assetsVolume+',target=/assets,readonly','--entrypoint','/bin/cat','postgres:18','/assets/fixture.txt'],{encoding:'utf8'});
  assert.equal(restoredText,'synthetic asset marker');
  // Deliberately synthesize a trusted/pinned but semantically incomplete bundle.
  // Lower-level writer is used only here to bypass the staging asset check.
  // All bytes and identities in this integration are synthetic.
  const empty=join(root,'empty-archive');await mkdir(empty);
  const emptyTar=execFileSync('tar',['--format=ustar','-cf','-','-C',empty,'.']);
  const badBundle=await writeEncryptedBackup({
    root:out,recipient,metadata:envelope.manifest.metadata,capture:envelope.capture,
    source:async n=>({stream:Readable.from([n==='database.dump'?dump:emptyTar]),done:Promise.resolve()}),
    verifyQuiescence:async()=>{}
  });
  let missingProject;
  await assert.rejects(restoreDisposable(await recoveryOptions(badBundle)),e=>{
    const m=/Recovery failed; isolated namespace retained for inspection: (studio-t04-restore-[a-f0-9]{32})/.exec(e.message);
    if(!m||!/Missing referenced asset/.test(e.message))return false;
    missingProject=m[1];return true;
  });
  assert.ok(missingProject);
  assert.equal((await readRecoveryJournal(workspaceRoot,missingProject)).state,'QUARANTINED_FAILED');
  const missingIds=docker(['ps','-aq','--no-trunc','--filter','label=studio.recovery.id='+missingProject],{encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
  assert.equal(missingIds.length,1);
  assert.equal(docker(['inspect','--format','{{.State.Running}}',missingIds[0]],{encoding:'utf8'}).trim(),'false');
  if(ci){
    docker(['rm','-f',missingIds[0]]);
  }else console.log('Missing-asset synthetic recovery namespace retained: '+missingProject);
  // A dump containing a postgres-owned object cannot be restored by the
  // unprivileged import session. Failed target must be stopped/quarantined.
  query(pg,'CREATE TABLE public.t04_privileged_owner_fixture(value text)');
  let rejected;
  try{
    const incompatible=await backupStaging(options);
    const pin=createHash('sha256').update(await readFile(join(incompatible,'manifest.json.age'))).digest('hex');
    await assert.rejects(restoreDisposable(await recoveryOptions(incompatible)),e=>{
      const m=/Recovery failed; isolated namespace retained for inspection: (studio-t04-restore-[a-f0-9]{32})/.exec(e.message);
      if(!m)return false;
      rejected=m[1];return true;
    });
  }finally{query(pg,'DROP TABLE public.t04_privileged_owner_fixture');}
  assert.ok(rejected);
  assert.equal((await readRecoveryJournal(workspaceRoot,rejected)).state,'QUARANTINED_FAILED');
  const failedIds=docker(['ps','-aq','--no-trunc','--filter','label=studio.recovery.id='+rejected],{encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
  assert.equal(failedIds.length,1);
  assert.equal(docker(['inspect','--format','{{.State.Running}}',failedIds[0]],{encoding:'utf8'}).trim(),'false');
  assert.equal(docker(['inspect','--format','{{.HostConfig.NetworkMode}}',failedIds[0]],{encoding:'utf8'}).trim(),'none');
  assert.equal((await stopInterruptedRecovery(workspaceRoot,rejected)).status,'QUARANTINED_STOPPED');
  assert.equal((await readRecoveryJournal(workspaceRoot,rejected)).state,'QUARANTINED_STOPPED');
  if(ci){
    docker(['rm','-f',failedIds[0]]);
  }else console.log('Failed synthetic recovery namespace retained: '+rejected);
  // A non-superuser dump may still weaken RLS or ACL. Compare to trusted migration schema.
  query(pg,'ALTER TABLE secret_vault DISABLE ROW LEVEL SECURITY; GRANT DELETE ON secret_vault TO studio_app');
  let unsafeProject;
  try{
    const unsafe=await backupStaging(options);
    await assert.rejects(restoreDisposable(await recoveryOptions(unsafe)),e=>{
      const m=/Recovery failed; isolated namespace retained for inspection: (studio-t04-restore-[a-f0-9]{32})/.exec(e.message);
      if(!m||!/schema\/ACL\/ownership\/RLS differs/.test(e.message))return false;
      unsafeProject=m[1];return true;
    });
  }finally{query(pg,'ALTER TABLE secret_vault ENABLE ROW LEVEL SECURITY; REVOKE DELETE ON secret_vault FROM studio_app');}
  assert.ok(unsafeProject);
  assert.equal((await readRecoveryJournal(workspaceRoot,unsafeProject)).state,'QUARANTINED_FAILED');
  const unsafeIds=docker(['ps','-aq','--no-trunc','--filter','label=studio.recovery.id='+unsafeProject],{encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
  assert.equal(unsafeIds.length,1);
  assert.equal(docker(['inspect','--format','{{.State.Running}}',unsafeIds[0]],{encoding:'utf8'}).trim(),'false');
  if(ci){
    docker(['rm','-f',unsafeIds[0]]);
  }else console.log('Unsafe synthetic recovery namespace retained: '+unsafeProject);
});
