// Quarantined recovery drill only. Does not use source Compose or start Studio.
import { createDockerRunner,assertLocalDocker,CLEANUP_TIMEOUT } from './backup-docker.mjs';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, rm, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { withVerifiedBundle } from './backup-verify.mjs';
import { readInventory } from './backup-trust.mjs';
import { abortDeadline, checkFreeBytes, parseBytes, recoveryRequired } from './backup-limits.mjs';
import { REVIEWED_BACKUP_SCHEMA,assertReviewedMigrationHistory,assertArticleCommitmentContract,assertReviewedSchema } from './backup-schema-security.mjs';
import { createRecoveryJournal,readRecoveryJournal,stopRecoveryNamespace,recordStopped,inspectRecoveryNamespace,failRecovery,beginStop } from './backup-recovery-journal.mjs';
import { collectAssetRows, assetArchiveVerifier } from './backup-assets.mjs';

function queryDocker(docker,pg,sql,db='studio'){
  return docker(['exec','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d',db,'-At','-v','ON_ERROR_STOP=1','-c',sql]);
}
async function restoreStream(docker,decryptTo,name,args){
  const p=docker.launch(args,{stdio:['pipe','ignore','ignore'],stream:true});
  const child=p.child;
  const tasks=[p.done,Promise.resolve().then(()=>decryptTo(name,child.stdin))];
  try{await Promise.all(tasks);}catch(e){child.stdin.destroy();p.cancel();await Promise.allSettled(tasks);throw e;}
}
async function waitReady(docker,query,pg,signal){
  for(let i=0;i<60;i++){
    signal.throwIfAborted();
    try{
      const ready=await docker(['exec',pg,'pg_isready','-h','127.0.0.1','-U','postgres']);
      if(ready.includes('accepting connections')&&await query(pg,'SELECT 1','postgres')==='1')return;
    }catch{}
    await sleep(1000,undefined,{signal});
  }
  throw new Error('Recovery PostgreSQL readiness timeout');
}
const roleSql="CREATE ROLE studio_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION; CREATE ROLE studio_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;";
const safeRoleSql="SELECT count(*) FROM pg_roles WHERE rolname IN ('studio_app','studio_migrator') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication";
const importRole='studio_recovery_import';
const safeMembershipSql="SELECT count(*) FROM pg_auth_members WHERE member IN (SELECT oid FROM pg_roles WHERE rolname IN ('studio_app','studio_migrator')) OR roleid IN (SELECT oid FROM pg_roles WHERE rolname IN ('studio_app','studio_migrator'))";
export async function restoreDisposable(options){
  if(process.platform!=='linux')throw new Error('Operational restore requires Linux');
  const signal=abortDeadline(options.signal);
  let uncertain=false;
  const docker=createDockerRunner(signal,{onUncertain:()=>{uncertain=true;}});
  const query=(pg,sql,db)=>queryDocker(docker,pg,sql,db);
  await assertLocalDocker(docker);
  signal.throwIfAborted();
  if(options.schemaVersion!==REVIEWED_BACKUP_SCHEMA)throw new Error('Recovery requires reviewed schema '+REVIEWED_BACKUP_SCHEMA);
  return withVerifiedBundle({...options,signal},async ({envelope,decryptTo})=>{
    await assertReviewedMigrationHistory(envelope.capture.migrations);
    const project='studio-t04-restore-'+randomBytes(16).toString('hex');
    const pgName=project+'-postgres',pgVolume=project+'_pgdata',assetsVolume=project+'_assets';
    const tarName=project+'-assets-import';
    const label='studio.recovery.id='+project;
    const image=envelope.capture.postgres_image_id;
    // Require exact locally available captured image identity. No registry pull or tag fallback.
    if(await docker(['image','inspect','--format','{{.Id}}',image])!==image)throw new Error('Captured PostgreSQL image unavailable locally');
    const root=await realpath(options.workspaceRoot);
    if(/[,\r\n]/.test(root))throw new Error('Recovery workspace path contains unsupported mount characters');
    const journal=await createRecoveryJournal(root,project,options.inventoryPin);
    let credentials,pgId=null,importRoleCreated=false,resourcesAttempted=false;
    try{
      credentials=await mkdtemp(join(root,project+'-db-secret-'));
      const secret=join(credentials,'db_admin');
      // New random disposable database administrator credential, NOT the Vault key.
      // Host directory is private; 0444 inside permits the official PG image to read it.
      await writeFile(secret,randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o444});
      const volumes=(await docker(['volume','ls','--format','{{.Name}}'])).split(/\s+/);
      const containers=(await docker(['ps','-a','--format','{{.Names}}'])).split(/\s+/);
      if(volumes.some(n=>n.startsWith(project+'_'))||containers.some(n=>n.startsWith(project+'-'))){
        uncertain=true;throw new Error('Recovery namespace collision');
      }
      if((await inspectRecoveryNamespace(docker,project)).length){uncertain=true;throw new Error('Recovery namespace collision');}
      resourcesAttempted=true;
      for(const volume of [pgVolume,assetsVolume]){
        if(await docker(['volume','create','--label',label,volume])!==volume
          ||await docker(['volume','inspect','--format','{{index .Labels "studio.recovery.id"}}',volume])!==project)
          throw new Error('Unexpected recovery volume');
        const driver=JSON.parse(await docker(['volume','inspect','--format','{"driver":{{json .Driver}},"options":{{json .Options}}}',volume]));
        if(driver.driver!=='local'||(driver.options!==null&&Object.keys(driver.options).length))throw new Error('Only ordinary local recovery volumes supported');
      }
      const required=recoveryRequired(envelope.capture.database_bytes,envelope.manifest.files.find(f=>f.name==='assets.tar').bytes);
      const available=await docker(['run','--rm','--pull=never','--name',project+'-capacity','--label',label,'--network','none','--read-only','--cap-drop','ALL',
        '--security-opt','no-new-privileges','--user','1000:1000','--mount','type=volume,source='+pgVolume+',target=/pg,readonly,volume-nocopy',
        '--mount','type=volume,source='+assetsVolume+',target=/assets,readonly,volume-nocopy','--entrypoint','/bin/df',image,'--output=avail','-B1','/pg','/assets']);
      const free=available.split(/\s+/).slice(1);
      if(free.length!==2)throw new Error('Unexpected recovery capacity measurement');
      for(const value of free)checkFreeBytes(parseBytes(value),required);
      signal.throwIfAborted();
      pgId=await docker(['create','--pull=never','--name',pgName,'--label',label,'--label','studio.recovery.state=quarantined',
        '--network','none','--restart','no','--security-opt','no-new-privileges',
        '--mount','type=volume,source='+pgVolume+',target=/var/lib/postgresql',
        '--mount','type=bind,source='+secret+',target=/run/secrets/db_admin,readonly',
        '-e','POSTGRES_PASSWORD_FILE=/run/secrets/db_admin','-e','POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256',image]);
      if(!/^[a-f0-9]{64}$/.test(pgId))throw new Error('Unexpected recovery container identity');
      await docker(['start',pgId]);
      await waitReady(docker,query,pgId,signal);
      if(uncertain)throw new Error('Recovery daemon outcome uncertain during readiness');
      // PostgreSQL has initialized; do not retain a host-side password copy.
      await rm(credentials,{recursive:true,force:true});
      if(await docker(['inspect','--format','{{.HostConfig.NetworkMode}}',pgId])!=='none'
        ||await docker(['inspect','--format','{{.HostConfig.RestartPolicy.Name}}',pgId])!=='no'
        ||await docker(['port',pgId]))throw new Error('Recovery isolation check failed');
      if(Number(await query(pgId,'SHOW server_version_num','postgres'))!==envelope.capture.postgres_version_num)
        throw new Error('Recovery PostgreSQL version mismatch');
      await query(pgId,roleSql,'postgres');
      await query(pgId,"CREATE DATABASE studio OWNER studio_migrator TEMPLATE template0 ENCODING 'UTF8'",'postgres');
      await query(pgId,'REVOKE ALL ON DATABASE studio FROM PUBLIC; GRANT CONNECT ON DATABASE studio TO studio_app;','postgres');
      // The pinned dump remains trusted input. Use a genuinely non-superuser
      // session (SET ROLE alone on a postgres session is not a security boundary).
      // Application roles stay NOLOGIN throughout. The disposable import role
      // can assume only the schema owner and is removed before acceptance.
      await query(pgId,'CREATE ROLE '+importRole+' LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION; GRANT studio_migrator TO '+importRole+'; GRANT CONNECT ON DATABASE studio TO '+importRole+';','postgres');
      importRoleCreated=true;
      signal.throwIfAborted();
      await restoreStream(docker,decryptTo,'database.dump',['exec','-i','--user','postgres',pgId,'pg_restore',
        '--no-password','--exit-on-error','--single-transaction','--dbname=studio','--username='+importRole,'--role=studio_migrator']);
      await query(pgId,'REVOKE CONNECT ON DATABASE studio FROM '+importRole+'; DROP ROLE '+importRole+';','postgres');
      importRoleCreated=false;
      const migrations=JSON.parse(await query(pgId,"SELECT coalesce(json_agg(json_build_object('version',version,'checksum',checksum) ORDER BY version),'[]'::json) FROM schema_migrations"));
      if(JSON.stringify(migrations)!==JSON.stringify(envelope.capture.migrations))throw new Error('Restored migration history mismatch');
      if(await query(pgId,safeRoleSql,'postgres')!=='2'||await query(pgId,safeMembershipSql,'postgres')!=='0'
        ||await query(pgId,"SELECT count(*) FROM pg_roles WHERE rolname='"+importRole+"'",'postgres')!=='0'
        ||await query(pgId,"SELECT count(*) FROM pg_roles WHERE rolcanlogin AND rolname<>'postgres'",'postgres')!=='0')
        throw new Error('Unsafe recovery application roles');
      signal.throwIfAborted();
      await assertReviewedSchema({pg:pgId,query,docker,migrations:envelope.capture.migrations,signal});
      await assertArticleCommitmentContract(query,pgId);
      const rows=await collectAssetRows(query,pgId);
      signal.throwIfAborted();
      const mount='type=volume,source='+assetsVolume+',target=/assets,volume-nocopy';
      // Fresh volume only; transient helpers use no network or application secrets.
      await docker(['run','--rm','--pull=never','--name',project+'-chown','--label',label,'--network','none','--read-only','--cap-drop','ALL','--cap-add','CHOWN',
        '--security-opt','no-new-privileges','--user','0:0','--mount',mount,'--entrypoint','/bin/chown',image,'1000:1000','/assets']);
      await restoreStream(docker,decryptTo,'assets.tar',['run','--rm','-i','--pull=never','--name',tarName,'--label',label,
        '--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','1000:1000',
        '--mount',mount,'--entrypoint','/bin/tar',image,'--extract','--file=-','--directory=/assets',
        '--no-same-owner','--no-same-permissions','--no-overwrite-dir','--delay-directory-restore']);
      // Re-read extracted files through a separate read-only helper and verify all DB references.
      const verifyName=project+'-assets-verify';
      const scanProc=docker.launch(['run','--rm','--pull=never','--name',verifyName,'--label',label,'--network','none','--read-only','--cap-drop','ALL',
        '--security-opt','no-new-privileges','--user','1000:1000','--mount',mount+',readonly','--entrypoint','/bin/sh',image,'-ec','cd /assets; bad=$(find . \\( ! -uid 1000 -o ! -gid 1000 -o -perm /7022 -o \\( ! -type f ! -type d \\) \\) -print -quit); test -z "$bad"; bad=$(find . -type f -links +1 -print -quit); test -z "$bad"; exec tar --format=ustar -cf - .'],
        {stream:true});
      const scan=scanProc.child,scanDone=scanProc.done;
      const validator=assetArchiveVerifier(rows);
      let assetIntegrity;
      try{await Promise.all([scanDone,(async()=>{for await(const chunk of scan.stdout)validator.update(chunk);})()]);assetIntegrity=validator.finish();}
      catch(e){scan.stdout.destroy();scanProc.cancel();await scanDone.catch(()=>undefined);throw e;}
      // No app/poller is ever created; roles remain NOLOGIN. Only PG runs in quarantine.
      const ids=await inspectRecoveryNamespace(docker,project);
      if(ids.length!==1||ids[0].id!==pgId||!ids[0].running||ids[0].status!=='running')throw new Error('Unexpected recovery container');
      signal.throwIfAborted();
      if(uncertain)throw new Error('Recovery daemon outcome uncertain; verification refused');
      await journal.set('RESTORE_VERIFIED');
      signal.throwIfAborted();
      return {project,postgresContainer:pgId,pgVolume,assetsVolume,status:'quarantined',verification:'RESTORE_VERIFIED',verification_scope:'schema_acl_roles_and_referenced_asset_integrity',operational_acceptance:false,vault_key_check:'NOT_PERFORMED',publication_reconciliation:'NOT_PERFORMED',assetIntegrity,journal:journal.path};
    }catch(e){
      const cleanup=createDockerRunner(abortDeadline(undefined,CLEANUP_TIMEOUT),{timeoutMs:30000});
      if(!resourcesAttempted){
        try{await journal.set(uncertain?'QUARANTINE_UNCERTAIN':'QUARANTINED_FAILED');}
        catch{throw new Error('Recovery failed before resource creation: '+project+'; '+e.message+'; JOURNAL_WRITE_FAILED — durable state not confirmed');}
        throw new Error('Recovery failed before resource creation: '+project+'; '+e.message+(uncertain?'; manual incident handling required':''));
      }
      if(pgId&&/^[a-f0-9]{64}$/.test(pgId)&&importRoleCreated){
        try{await queryDocker(cleanup,pgId,'ALTER ROLE '+importRole+' NOLOGIN;','postgres');}
        catch{uncertain=true;}
      }
      throw await failRecovery({docker:cleanup,project,journal,uncertain,reason:e.message});
    }finally{
      // No restart is authorized; the temporary admin file is not retained.
      if(credentials)await rm(credentials,{recursive:true,force:true}).catch(()=>undefined);
    }
  });
}
export async function stopInterruptedRecovery(workspaceRoot,project){
  const docker=createDockerRunner(abortDeadline(undefined,CLEANUP_TIMEOUT),{timeoutMs:30000});
  await assertLocalDocker(docker);
  const journal=await readRecoveryJournal(workspaceRoot,project);
  const pending=await beginStop(workspaceRoot,journal);
  let stopped;
  try{stopped=await stopRecoveryNamespace(docker,project);}
  catch(e){
    try{await recordStopped(workspaceRoot,pending,false);}
    catch{throw new Error(e.message+'; JOURNAL_WRITE_FAILED — durable state not confirmed');}
    throw e;
  }
  const state=await recordStopped(workspaceRoot,pending,true,{priorState:journal.state});
  if(state!=='QUARANTINED_STOPPED')throw new Error('Recovery namespace '+project+' remains QUARANTINE_UNCERTAIN; visible containers checked/stopped, pending daemon requests not disproven; manual incident handling required');
  return {project,prior_state:journal.state,stopped_containers:stopped,status:state,volumes_retained:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const [bundle,identity,workspaceRoot,inventoryPath,inventoryPin,recipientPin,confirmation,...extra]=process.argv.slice(2);
  try{
    if(bundle==='--stop-interrupted'&&identity&&workspaceRoot&&!inventoryPath){
      console.log(JSON.stringify(await stopInterruptedRecovery(identity,workspaceRoot)));
    }else{
    if(extra.length||confirmation!=='--disposable-only'||!bundle||!identity||!workspaceRoot||!inventoryPath)
      throw new Error('Usage: backup-restore-disposable.mjs BUNDLE IDENTITY WORKSPACE_ROOT TRUSTED_INVENTORY INVENTORY_SHA256 APPROVED_RECIPIENT_SHA256 --disposable-only');
    const inventory=await readInventory(inventoryPath);
    const controller=new AbortController();
    for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>controller.abort());
    const result=await restoreDisposable({bundle,identity,workspaceRoot,inventory,inventoryPin,recipientPin,manifestSha256:inventory.manifest_sha256,sourceCommit:inventory.source_commit,schemaVersion:inventory.schema_version,signal:controller.signal});
    console.log(JSON.stringify(result));
    }
  }catch(e){console.error(e.message);process.exitCode=1;}
}
