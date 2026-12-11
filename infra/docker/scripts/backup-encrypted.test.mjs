import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { writeEncryptedBackup } from './backup-encrypted.mjs';
import { verifyManifest } from './backup-manifest.mjs';

const metadata = { created_at: '2026-12-11T12:00:00.000Z', source_commit: 'a'.repeat(40),
  schema_version: '0007', postgres_major: 18, consistency: 'quiesced' };
const expected = { source_commit: metadata.source_commit, schema_version: metadata.schema_version };
const values = { 'database.dump': 'synthetic database', 'assets.tar': 'synthetic assets' };
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'studio-encrypted-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const identity = join(root,'identity');
  execFileSync('age-keygen',['-o',identity],{stdio:['ignore','ignore','pipe']});
  const recipient = execFileSync('age-keygen',['-y',identity],{encoding:'utf8'}).trim();
  const out = join(root,'out'); await mkdir(out,{mode:0o700});
  const source = async name => ({stream:Readable.from([Buffer.from(values[name])]),done:Promise.resolve()});
  return { root, identity, out, options:{root:out,recipient,metadata,capture:{synthetic:true},source,verifyQuiescence:async()=>{}} };
}
test('real age roundtrip, no plaintext on backup storage, manifest binds payloads', async t=>{
  const f=await fixture(t); const dir=await writeEncryptedBackup(f.options);
  assert.deepEqual((await readdir(dir)).sort(),['COMPLETE','assets.tar.age','database.dump.age','manifest.json.age']);
  const plain=join(f.root,'plain'); await mkdir(plain);
  const decrypt=name=>execFileSync('age',['-d','-i',f.identity,join(dir,name+'.age')]);
  const envelope=JSON.parse(decrypt('manifest.json'));
  for(const name of Object.keys(values)){
    assert.equal(decrypt(name).toString(),values[name]);
    assert.ok(!(await readFile(join(dir,name+'.age'))).includes(Buffer.from(values[name])));
    await writeFile(join(plain,name),decrypt(name));
  }
  await verifyManifest(plain,envelope.manifest,expected);
  assert.equal(envelope.bundle_version,2);
});
test('wrong identity, corruption and truncation fail age decryption',async t=>{
  const f=await fixture(t); const dir=await writeEncryptedBackup(f.options);
  const path=join(dir,'database.dump.age'), original=await readFile(path);
  const wrong=join(f.root,'wrong');
  execFileSync('age-keygen',['-o',wrong],{stdio:['ignore','ignore','pipe']});
  const decrypt=id=>execFileSync('age',['-d','-i',id,path],{stdio:['ignore','pipe','pipe']});
  assert.throws(()=>decrypt(wrong));
  const bad=Buffer.from(original); bad[bad.length-1]^=1; await writeFile(path,bad);
  assert.throws(()=>decrypt(f.identity));
  await writeFile(path,original.subarray(0,original.length-1)); assert.throws(()=>decrypt(f.identity));
});
test('failed capture or changed source leaves no complete backup',async t=>{
  const f=await fixture(t);
  await assert.rejects(writeEncryptedBackup({...f.options,source:async name=>({
    stream:Readable.from([Buffer.from(values[name])]),done:Promise.resolve().then(()=>{throw new Error('capture failed')})
  })}),/capture failed/);
  assert.deepEqual(await readdir(f.out),[]);
  let checks=0;
  await assert.rejects(writeEncryptedBackup({...f.options,verifyQuiescence:async()=>{if(++checks===2)throw new Error('changed')}}),/changed/);
  assert.deepEqual(await readdir(f.out),[]);
});
test('rejects invalid recipient and preserves prior backup',async t=>{
  const f=await fixture(t); const first=await writeEncryptedBackup(f.options);
  await assert.rejects(writeEncryptedBackup({...f.options,recipient:'not-a-key'}));
  const second=await writeEncryptedBackup(f.options);
  assert.notEqual(first,second);
  assert.equal((await readdir(f.out)).length,2);
});

test('rejects non-private Linux backup root',async t=>{
  if(process.platform==='win32'){t.skip('Windows ACL verification is an operator gate');return;}
  const f=await fixture(t);
  const broad=join(f.root,'broad');
  await mkdir(broad,{mode:0o755});
  await assert.rejects(writeEncryptedBackup({...f.options,root:broad}),/Private directory/);
  assert.deepEqual(await readdir(broad),[]);
});

test('size ceiling and pre-cancelled backup leave no completed directory',async t=>{
  const f=await fixture(t);
  await assert.rejects(writeEncryptedBackup({...f.options,maxBytes:2n}),/size limit/);
  const c=new AbortController();c.abort();
  await assert.rejects(writeEncryptedBackup({...f.options,signal:c.signal}));
  assert.deepEqual(await readdir(f.out),[]);
});

test('in-flight capture cancellation removes incomplete output',async t=>{
  const f=await fixture(t),controller=new AbortController();
  const {PassThrough}=await import('node:stream');
  const stream=new PassThrough();
  const timer=setTimeout(()=>controller.abort(),30);
  try{
    await assert.rejects(writeEncryptedBackup({...f.options,signal:controller.signal,source:async()=>({
      stream,done:Promise.resolve(),cancel:()=>stream.destroy()
    })}));
    assert.deepEqual(await readdir(f.out),[]);
  }finally{clearTimeout(timer);stream.destroy();}
});
