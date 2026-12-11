// Real Docker/PG18 capture test. Only run on a disposable GitHub runner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, mkdir, readdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { backupStaging } from './backup-staging.mjs';
import { verifyManifest } from './backup-manifest.mjs';
import { restoreDisposable } from './backup-restore-disposable.mjs';

const docker = (args, options={}) => execFileSync('docker',args,{stdio:['pipe','pipe','pipe'],timeout:120000,...options});
const query = (pg, sql, db='studio') => docker(['exec','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d',db,'-At','-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8'}).trim();

test('real PG18 and Assets capture, quiescence gates and isolated restore',{timeout:360000},async t=>{
  assert.equal(process.env.GITHUB_ACTIONS,'true','disposable GitHub Actions runner required');
  assert.equal(process.env.CI,'true');
  const project='studio-t04-backup-test-'+randomBytes(6).toString('hex');
  const volume=project+'_assets';
  const pg=project+'-postgres';
  const root=await mkdtemp(join(tmpdir(),'studio-capture-ci-'));
  const out=join(root,'backup'); await mkdir(out);
  const identity=join(root,'identity');
  const owned=[];
  let volumeOwned=false;
  t.after(async()=>{
    for(const name of owned.reverse()) { try { docker(['rm','-f',name]); } catch {} }
    if(volumeOwned) { try { docker(['volume','rm',volume]); } catch {} }
    await rm(root,{recursive:true,force:true});
  });
  const label=['--label','com.docker.compose.project='+project];
  const create=(name,args)=>{
    docker(['create','--name',name,...label,...args]);
    owned.push(name);
  };
  docker(['pull','postgres:18']);
  docker(['volume','create',...label,volume]); volumeOwned=true;
  const mount=['--mount','type=volume,source='+volume+',target=/var/lib/studio/assets'];
  create(pg,['--label','com.docker.compose.service=postgres','--network','none',
    '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
  docker(['start',pg]);
  for(let i=0;i<60;i++){
    try { if(query(pg,'SELECT 1','postgres')==='1' && docker(['exec',pg,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'}).includes('accepting connections')) break; }
    catch {}
    if(i===59) throw new Error('PG18 did not become ready');
    await sleep(1000);
  }
  query(pg,'CREATE DATABASE studio','postgres');
  query(pg,"CREATE TABLE schema_migrations(version text PRIMARY KEY, checksum text NOT NULL); INSERT INTO schema_migrations VALUES('0001','"+'a'.repeat(64)+"'); CREATE TABLE backup_fixture(value text); INSERT INTO backup_fixture VALUES ('synthetic DB marker')");
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec',
    'printf "synthetic asset marker" >/var/lib/studio/assets/fixture.txt; chmod 755 /var/lib/studio/assets; chmod 644 /var/lib/studio/assets/fixture.txt']);
  for(const service of ['api','worker']){
    const name=project+'-'+service;
    create(name,['--label','com.docker.compose.service='+service,'--network','none',...mount,'--entrypoint','/bin/true','postgres:18']);
    docker(['start','-a',name]);
  }
  execFileSync('age-keygen',['-o',identity],{stdio:['ignore','ignore','pipe']});
  const recipient=execFileSync('age-keygen',['-y',identity],{encoding:'utf8'}).trim();
  const options={project,root:out,recipient,sourceCommit:'a'.repeat(40)};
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
  // Reject symlink inside the source asset volume, not merely the bundle payload.
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','ln -s fixture.txt /var/lib/studio/assets/link']);
  await assert.rejects(backupStaging(options));
  assert.deepEqual(await readdir(out),[]);
  docker(['run','--rm','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec','rm /var/lib/studio/assets/link']);
  const dir=await backupStaging(options);
  const decrypt=name=>execFileSync('age',['-d','-i',identity,join(dir,name+'.age')],{maxBuffer:16*1024*1024});
  const envelope=JSON.parse(decrypt('manifest.json'));
  assert.equal(envelope.manifest.metadata.schema_version,'0001');
  assert.equal(envelope.capture.source_project,project);
  assert.match(envelope.capture.runtime_image_id,/^sha256:[a-f0-9]{64}$/);
  const dump=decrypt('database.dump'), assets=decrypt('assets.tar');
  const plain=join(root,'synthetic-plain'); await mkdir(plain);
  await writeFile(join(plain,'database.dump'),dump);
  await writeFile(join(plain,'assets.tar'),assets);
  await verifyManifest(plain,envelope.manifest,{source_commit:options.sourceCommit,schema_version:'0001'});
  const toc=docker(['exec','-i','--user','postgres',pg,'pg_restore','--list'],{input:dump,encoding:'utf8'});
  assert.match(toc,/backup_fixture/);
  const text=docker(['run','--rm','-i','--network','none','--entrypoint','/bin/tar','postgres:18','-xOf','-','./fixture.txt'],{input:assets,encoding:'utf8'});
  assert.equal(text,'synthetic asset marker');
  assert.deepEqual((await readdir(dir)).sort(),['COMPLETE','assets.tar.age','database.dump.age','manifest.json.age']);
  // Restore verified data into a completely different, network-none namespace.
  const workspaceRoot=join(root,'restore-work'); await mkdir(workspaceRoot);
  const manifestSha256=createHash('sha256').update(await readFile(join(dir,'manifest.json.age'))).digest('hex');
  const restored=await restoreDisposable({bundle:dir,identity,workspaceRoot,manifestSha256,sourceCommit:options.sourceCommit,schemaVersion:'0001'});
  t.after(()=>{
    try{docker(['rm','-f',restored.postgresContainer]);}catch{}
    for(const v of [restored.pgVolume,restored.assetsVolume]){try{docker(['volume','rm',v]);}catch{}}
  });
  assert.equal(restored.status,'quarantined');
  assert.notEqual(restored.assetsVolume,volume);
  assert.equal(query(restored.postgresContainer,'SELECT value FROM backup_fixture'),'synthetic DB marker');
  assert.equal(query(pg,'SELECT value FROM backup_fixture'),'synthetic DB marker');
  assert.equal(query(restored.postgresContainer,"SELECT count(*) FROM pg_roles WHERE rolname IN ('studio_app','studio_migrator') AND NOT rolcanlogin"),'2');
  assert.equal(docker(['inspect','--format','{{.HostConfig.NetworkMode}}',restored.postgresContainer],{encoding:'utf8'}).trim(),'none');
  assert.equal(docker(['port',restored.postgresContainer],{encoding:'utf8'}).trim(),'');
  assert.equal(docker(['ps','-aq','--no-trunc','--filter','label=studio.recovery.id='+restored.project],{encoding:'utf8'}).trim(),restored.postgresContainer);
  const restoredText=docker(['run','--rm','--network','none','--read-only','--user','1000:1000','--mount',
    'type=volume,source='+restored.assetsVolume+',target=/assets,readonly','--entrypoint','/bin/cat','postgres:18','/assets/fixture.txt'],{encoding:'utf8'});
  assert.equal(restoredText,'synthetic asset marker');
});
