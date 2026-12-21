import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { validateReleaseLock,verifyReleaseLock } from './registry-lock.mjs';
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64),commit='d'.repeat(40);
const sample=()=>({format:1,release:'0.1.0-rc.1',source_commit:commit,platform:'linux/amd64',namespace:'sample-owner',
  images:{runtime:'docker.io/sample-owner/studio-runtime@sha256:'+a,dashboard:'docker.io/sample-owner/studio-dashboard@sha256:'+b,postgres:'docker.io/library/postgres@sha256:'+c},
  validation:{ci_run_id:'123',evidence_sha256:a}});
test('valid digest-only release inventory, independent pin and commit',()=>{
  const v=sample(),buf=Buffer.from(JSON.stringify(v));
  assert.deepEqual(verifyReleaseLock(buf,createHash('sha256').update(buf).digest('hex'),commit),v);
  assert.throws(()=>verifyReleaseLock(buf,b,commit),/hash mismatch/);
  assert.throws(()=>verifyReleaseLock(buf,createHash('sha256').update(buf).digest('hex'),'e'.repeat(40)),/revision mismatch/);
});
test('reject mutable tags, alternate registries, role substitution and malformed input',()=>{
  for(const ref of ['docker.io/sample-owner/studio-runtime:latest','evil.example/sample-owner/studio-runtime@sha256:'+a,'docker.io/other/studio-runtime@sha256:'+a,'docker.io/sample-owner/studio-dashboard@sha256:'+a,'docker.io/sample-owner/studio-runtime@sha256:'+a+';evil']){
    const v=sample();v.images.runtime=ref;assert.throws(()=>validateReleaseLock(v));
  }
  for(const patch of [{format:0},{platform:'linux/arm64'},{release:'latest'},{extra:true},{namespace:'a/b'},{source_commit:'main'},{validation:{ci_run_id:'1',evidence_sha256:'x'}}])
    assert.throws(()=>validateReleaseLock({...sample(),...patch}));
});
test('registry Compose removes all builds, preserves existing service and isolation contract',()=>{
  const v=sample();
  const env={...process.env,STUDIO_DB_ADMIN_PASSWORD:'a'.repeat(64),STUDIO_DB_APP_PASSWORD:'b'.repeat(64),
    STUDIO_DB_MIGRATOR_PASSWORD:'c'.repeat(64),STUDIO_MASTER_KEY:Buffer.alloc(32).toString('base64'),
    STUDIO_RUNTIME_IMAGE:v.images.runtime,STUDIO_DASHBOARD_IMAGE:v.images.dashboard,STUDIO_POSTGRES_IMAGE:v.images.postgres};
  const command=['compose','--env-file','/dev/null','-p','studio-registry-check','-f','infra/docker/compose.yml'];
  const config=(extra,e=env)=>JSON.parse(execFileSync('docker',[...command,...extra,'config','--format','json'],{encoding:'utf8',env:e}));
  const base=config([]),merged=config(['-f','infra/docker/compose.registry.yml']);
  assert.deepEqual(Object.keys(merged.services).sort(),Object.keys(base.services).sort());
  for(const [name,service] of Object.entries(merged.services)){
    assert.equal(service.build,undefined);
    assert.equal(service.platform,v.platform);
    assert.equal(service.image,name==='postgres'?v.images.postgres:name==='dashboard'?v.images.dashboard:v.images.runtime);
    const strip=({build,image,platform,...rest})=>rest;
    assert.deepEqual(strip(service),strip(base.services[name]),name);
  }
  for(const key of ['networks','volumes','secrets'])assert.deepEqual(merged[key],base[key]);
  assert.throws(()=>config(['-f','infra/docker/compose.registry.yml'],{...env,STUDIO_RUNTIME_IMAGE:''}));
});

test('format 2 uses one private Docker Hub repository, distinct digests, no tags',()=>{
  const v=sample();v.format=2;
  v.images.runtime='docker.io/sample-owner/studio@sha256:'+a;
  v.images.dashboard='docker.io/sample-owner/studio@sha256:'+b;
  assert.equal(validateReleaseLock(v),v);
  assert.throws(()=>validateReleaseLock({...v,images:{...v.images,dashboard:v.images.runtime}}));
  assert.throws(()=>validateReleaseLock({...v,images:{...v.images,runtime:'docker.io/sample-owner/studio:runtime-0.1.0'}}));
  assert.throws(()=>validateReleaseLock({...v,format:1}));
});

test('format 2 current and previous pinned inventories resolve independently without build or service startup',()=>{
 const current=sample();current.format=2;
 current.images.runtime='docker.io/sample-owner/studio@sha256:'+a;
 current.images.dashboard='docker.io/sample-owner/studio@sha256:'+b;
 const previous=structuredClone(current);previous.release='0.0.9';previous.source_commit='f'.repeat(40);
 previous.images.runtime='docker.io/sample-owner/studio@sha256:'+'1'.repeat(64);
 previous.images.dashboard='docker.io/sample-owner/studio@sha256:'+'2'.repeat(64);
 for(const lock of [current,previous]){
  const bytes=Buffer.from(JSON.stringify(lock));
  const pin=createHash('sha256').update(bytes).digest('hex');
  const v=verifyReleaseLock(bytes,pin,lock.source_commit);
  const env={...process.env,STUDIO_DB_ADMIN_PASSWORD:'a'.repeat(64),STUDIO_DB_APP_PASSWORD:'b'.repeat(64),
    STUDIO_DB_MIGRATOR_PASSWORD:'c'.repeat(64),STUDIO_MASTER_KEY:Buffer.alloc(32).toString('base64'),
    STUDIO_RUNTIME_IMAGE:v.images.runtime,STUDIO_DASHBOARD_IMAGE:v.images.dashboard,STUDIO_POSTGRES_IMAGE:v.images.postgres};
  const config=JSON.parse(execFileSync('docker',['compose','--env-file','/dev/null','-p','studio-registry-check','-f','infra/docker/compose.yml','-f','infra/docker/compose.registry.yml','config','--format','json'],{encoding:'utf8',env}));
  for(const [name,service] of Object.entries(config.services)){
   assert.equal(service.build,undefined);
   assert.equal(service.image,name==='postgres'?v.images.postgres:name==='dashboard'?v.images.dashboard:v.images.runtime);
  }
  assert.throws(()=>verifyReleaseLock(bytes,pin,lock===current?previous.source_commit:current.source_commit));
 }
});
