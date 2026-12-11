// Local, explicitly quiesced T04 staging source only. Never stops or starts services.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { childExit, writeEncryptedBackup } from './backup-encrypted.mjs';
import { payloadVerifier } from './backup-payload.mjs';
import { privateRoot } from './backup-private-root.mjs';
import { approvedRecipient, inventoryCandidate } from './backup-trust.mjs';
import { abortDeadline, MAX_PAYLOAD, requireCapacity, parseBytes } from './backup-limits.mjs';
import { startFence, TABLES_SQL } from './backup-fence.mjs';
import { collectAssetRows, assetArchiveVerifier } from './backup-assets.mjs';
import { randomBytes } from 'node:crypto';

const exec = promisify(execFile);
const allowed = /^studio-t04(?:-backup-test-[a-z0-9]{8,32})?$/;
const sha = /^[a-f0-9]{40}$/;
const image = /^sha256:[a-f0-9]{64}$/;
async function docker(args) {
  try {
    return (await exec('docker', args, { maxBuffer: 1024 * 1024, timeout: 30000, windowsHide: true })).stdout.trim();
  } catch { throw new Error('Docker inspection or PostgreSQL query failed'); }
}
function streamDocker(args,signal) {
  const p = spawn('docker', args, { stdio: ['ignore', 'pipe', 'ignore'], signal,killSignal:'SIGKILL', windowsHide: true });
  return { stream: p.stdout, done: childExit(p, 'backup capture'), cancel: () => p.kill('SIGKILL') };
}
function inside(parent, child) {
  const p = relative(parent, child);
  return p === '' || (!isAbsolute(p) && p !== '..' && !p.startsWith('..' + sep));
}
async function localDocker() {
  if (process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT) throw new Error('Explicit Docker host/context overrides are not allowed');
  const endpoint = JSON.parse(await docker(['context','inspect','--format','{{json .Endpoints.docker.Host}}']));
  if (typeof endpoint !== 'string' || !/^(?:unix:\/\/|npipe:\/\/)/.test(endpoint)) throw new Error('Local Docker endpoint required');
}
const inspectFormat = '{"id":{{json .Id}},"image":{{json .Image}},"status":{{json .State.Status}},"exit":{{json .State.ExitCode}},"oom":{{json .State.OOMKilled}},"started":{{json .State.StartedAt}},"finished":{{json .State.FinishedAt}},"restarts":{{json .RestartCount}},"mounts":{{json .Mounts}},"service":{{json (index .Config.Labels "com.docker.compose.service")}}}';
async function inspectProject(project) {
  const ids = (await docker(['ps','-aq','--no-trunc','--filter','label=com.docker.compose.project='+project])).split(/\s+/).filter(Boolean);
  if (!ids.length || ids.some(id => !/^[a-f0-9]{64}$/.test(id))) throw new Error('Source project not found');
  const all = await Promise.all(ids.map(async id => JSON.parse(await docker(['inspect','--format',inspectFormat,id]))));
  const service = name => {
    const matches = all.filter(c => c.service === name);
    if (matches.length !== 1) throw new Error('Expected exactly one ' + name + ' container');
    return matches[0];
  };
  const pg = service('postgres'), api = service('api'), worker = service('worker');
  if (pg.status !== 'running' || !image.test(pg.image) || !image.test(api.image)) throw new Error('Invalid source services');
  for (const c of all) {
    if (c.id === pg.id) continue;
    if (!['exited','created'].includes(c.status) || (c.status === 'exited' && (c.exit !== 0 || c.oom)))
      throw new Error('Source writers must be stopped cleanly');
  }
  if (api.status !== 'exited' || worker.status !== 'exited') throw new Error('API and worker require clean shutdown evidence');
  const assets = api.mounts.filter(m => m.Type === 'volume' && m.Destination === '/var/lib/studio/assets');
  if (assets.length !== 1 || assets[0].Name !== project + '_assets'
    || !worker.mounts.some(m => m.Type === 'volume' && m.Name === assets[0].Name && m.Destination === '/var/lib/studio/assets'))
    throw new Error('Expected shared Compose assets volume');
  const pgMount = pg.mounts.filter(m=>m.Type==='volume'&&m.Destination==='/var/lib/postgresql');
  if(pgMount.length!==1||pgMount[0].Name!==project+'_pgdata')
    throw new Error('Expected Compose PostgreSQL volume');
  const pgdata=pgMount[0].Name;
  for(const name of [pgdata,assets[0].Name]){
    const driver=JSON.parse(await docker(['volume','inspect','--format','{"driver":{{json .Driver}},"options":{{json .Options}}}',name]));
    if(driver.driver!=='local'||(driver.options!==null&&Object.keys(driver.options).length))throw new Error('Only ordinary local Docker volumes supported');
  }
  if(await docker(['volume','inspect','--format','{{index .Labels "com.docker.compose.project"}}',pgdata])!==project)
    throw new Error('Unexpected PostgreSQL volume ownership');
  if(await docker(['ps','-q','--no-trunc','--filter','volume='+pgdata])!==pg.id)
    throw new Error('Unexpected PostgreSQL volume mount');
  const volume = assets[0].Name;
  if (await docker(['volume','inspect','--format','{{index .Labels "com.docker.compose.project"}}',volume]) !== project)
    throw new Error('Unexpected assets volume ownership');
  if (await docker(['ps','-q','--filter','volume='+volume])) throw new Error('Assets volume still mounted by a running container');
  return { pg: pg.id, api: api.id, worker: worker.id, runtime_image_id: api.image, postgres_image_id: pg.image, volume, pgdata,
    lifecycle: all.map(c=>({id:c.id,status:c.status,started:c.started,finished:c.finished,restarts:c.restarts})).sort((a,b)=>a.id.localeCompare(b.id)) };
}
async function query(pg, sql) {
  return docker(['exec','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d','studio','-At','-v','ON_ERROR_STOP=1','-c',sql]);
}
async function snapshot(project,fencePid='0') {
  const s = await inspectProject(project);
  if (await query(s.pg, "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND pid<>"+fencePid) !== '0')
    throw new Error('Database has other sessions; exclusive maintenance required');
  if (await query(s.pg, "SELECT count(*) FROM pg_prepared_xacts WHERE database=current_database()") !== '0')
    throw new Error('Prepared transactions must be reconciled before backup');
  const version = Number(await query(s.pg, 'SHOW server_version_num'));
  if (!Number.isInteger(version) || Math.floor(version/10000) !== 18) throw new Error('PostgreSQL 18 required');
  const migrations = JSON.parse(await query(s.pg, "SELECT coalesce(json_agg(json_build_object('version',version,'checksum',checksum) ORDER BY version),'[]'::json) FROM schema_migrations"));
  if (!Array.isArray(migrations) || migrations.length === 0 || migrations.some((m,i) =>
    m.version !== String(i+1).padStart(4,'0') || typeof m.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(m.checksum)))
    throw new Error('Unexpected migration history');
  return { ...s, postgres_version_num: version, migrations,tables:JSON.parse(await query(s.pg,TABLES_SQL)) };
}
export async function backupStaging({ project, root, recipient, recipientPin, custodyId, sourceCommit, signal:inputSignal }) {
  if(process.platform!=='linux')throw new Error('Operational backup requires Linux');
  approvedRecipient(recipient,recipientPin);
  if(!/^[A-Za-z0-9._-]{1,80}$/.test(custodyId??''))throw new Error('Approved custody reference required');
  const signal=abortDeadline(inputSignal);
  signal.throwIfAborted();
  if (!allowed.test(project) || !sha.test(sourceCommit)) throw new Error('Explicit staging project and source commit required');
  const parent = await privateRoot(root);
  const repo = await realpath(fileURLToPath(new URL('../../../', import.meta.url)));
  if (inside(repo,parent)) throw new Error('Backup directory must be outside repository');
  if (process.env.STUDIO_SECRETS_DIR) {
    const secrets = await realpath(process.env.STUDIO_SECRETS_DIR);
    if (inside(secrets,parent) || inside(parent,secrets)) throw new Error('Backup and secret directories must be separate');
  }
  await localDocker();
  const initial = await snapshot(project);
  if(initial.migrations.at(-1).version!=='0007')throw new Error('Asset and security contract requires reviewed schema 0007');
  const helper='studio-t04-capture-'+randomBytes(16).toString('hex');
  const label='studio.capture.id='+helper;
  const fence=await startFence(initial.pg,initial.tables,signal,helper+'-fence');
  try{
  const dbBytes=parseBytes(await query(initial.pg,'SELECT pg_database_size(current_database())'));
  if(dbBytes>MAX_PAYLOAD)throw new Error('Database exceeds reviewed staging capacity');
  const assetEstimate=parseBytes((await docker(['run','--rm','--pull=never','--name',helper,'--label',label,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','1000:1000','--mount','type=volume,source='+initial.volume+',target=/assets,readonly,volume-nocopy','--entrypoint','/usr/bin/du',initial.runtime_image_id,'-sb','/assets'])).split(/\s+/)[0]);
  if(assetEstimate>MAX_PAYLOAD)throw new Error('Assets exceed reviewed staging capacity');
  await requireCapacity(parent,dbBytes+assetEstimate+128n*1024n**2n);
  const verifyQuiescence = async () => {
    signal.throwIfAborted();
    await fence.check();
    if (JSON.stringify(await snapshot(project,fence.pid)) !== JSON.stringify(initial)) throw new Error('Source changed during backup');
  };
  await verifyQuiescence();
  const rows=await collectAssetRows(query,initial.pg);
  const metadata = { created_at: new Date().toISOString(), source_commit: sourceCommit,
    schema_version: initial.migrations.at(-1).version, postgres_major: 18, consistency: 'quiesced' };
  const capture = { runtime_image_id: initial.runtime_image_id, postgres_image_id: initial.postgres_image_id,
    postgres_version_num: initial.postgres_version_num, migrations: initial.migrations,
    source_project: project, source_commit_provenance: 'operator_declared',recipient_sha256:recipientPin,custody_id:custodyId,database_bytes:dbBytes.toString() };
  let capturedAssets;
  const tarArgs=['run','--rm','--pull=never','--name',helper,'--label',label,'--network','none','--read-only','--cap-drop','ALL',
      '--security-opt','no-new-privileges','--user','1000:1000','--mount',
      'type=volume,source='+initial.volume+',target=/assets,readonly,volume-nocopy',
      '--entrypoint','/bin/sh',initial.runtime_image_id,'-ec',
      'cd /assets; bad=$(find . ! -type f ! -type d -print -quit); test -z "$bad"; bad=$(find . -type f -links +1 -print -quit); test -z "$bad"; exec tar --format=ustar -cf - .'];
  const source = async name => {
    await verifyQuiescence();
    const validator=payloadVerifier(name);
    if (name === 'database.dump') return {...streamDocker(['exec','--user','postgres',initial.pg,
      'pg_dump','-w','-U','postgres','-d','dbname=studio application_name='+helper+'-dump','--format=custom','--snapshot='+fence.snapshot],signal),validator};
    if (name !== 'assets.tar') throw new Error('Unsupported payload');
    const assets=assetArchiveVerifier(rows);
    return {...streamDocker(tarArgs,signal),validator:{
      update(chunk){validator.update(chunk);assets.update(chunk);},
      finish(){validator.finish();capturedAssets=assets.finish();}
    }};
  };
  const verifyFinal=async()=>{
    await verifyQuiescence();
    if(!capturedAssets)return;
    const scan=streamDocker(tarArgs,signal),validator=assetArchiveVerifier(rows);
    try{
      await Promise.all([scan.done,(async()=>{for await(const chunk of scan.stream)validator.update(chunk);})()]);
      const again=validator.finish();
      if(again.archiveSha256!==capturedAssets.archiveSha256)throw new Error('Asset archive changed during backup');
      await verifyQuiescence();
    }catch(e){scan.stream.destroy();scan.cancel();await scan.done.catch(()=>undefined);throw e;}
  };
  return await writeEncryptedBackup({ root: parent, recipient, metadata, capture, source, verifyQuiescence:verifyFinal,signal });
  }finally{
    // A killed Docker CLI may leave a container alive. Only stop our labelled helper.
    try{if(await docker(['inspect','--format','{{index .Config.Labels "studio.capture.id"}}',helper])===helper)await docker(['stop','--time','5',helper]);}catch{}
    await fence.close();
    // The local Docker CLI can exit before a server-side backend does. Only
    // terminate exact random application names owned by this invocation.
    try{await query(initial.pg,"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=current_database() AND usename='postgres' AND application_name IN ('"+helper+"-fence','"+helper+"-dump')");}catch{}

  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [project, root, recipient, recipientPin, custodyId, sourceCommit, confirmation, ...extra] = process.argv.slice(2);
  try {
    if (extra.length || confirmation !== '--maintenance-confirmed' || !root || !recipient || !/^[A-Za-z0-9._-]{1,80}$/.test(custodyId??''))
      throw new Error('Usage: backup-staging.mjs PROJECT BACKUP_ROOT AGE_RECIPIENT APPROVED_RECIPIENT_SHA256 CUSTODY_ID SOURCE_COMMIT --maintenance-confirmed');
    const controller=new AbortController();
    for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>controller.abort());
    const dir = await backupStaging({ project, root, recipient, recipientPin,custodyId, sourceCommit,signal:controller.signal });
    const candidate=await inventoryCandidate(dir,{sourceCommit,schemaVersion:'0007',recipientPin,custodyId});
    console.log(JSON.stringify({status:'BACKUP_COMPLETED',directory:dir,inventory_candidate:candidate.record,inventory_candidate_sha256:candidate.pin}));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
