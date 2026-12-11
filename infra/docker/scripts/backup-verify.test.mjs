import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp,mkdir,readFile,writeFile,rm,unlink,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable,Writable } from 'node:stream';
import { writeEncryptedBackup } from './backup-encrypted.mjs';
import { withVerifiedBundle } from './backup-verify.mjs';
import { inventoryCandidate,digest,inventoryDigest } from './backup-trust.mjs';
import { AssetTarValidator } from './backup-ustar.mjs';
const sourceCommit='a'.repeat(40),schemaVersion='0001';
const metadata={created_at:'2026-12-11T12:00:00.000Z',source_commit:sourceCommit,schema_version:schemaVersion,postgres_major:18,consistency:'quiesced'};
const capture={runtime_image_id:'sha256:'+'b'.repeat(64),postgres_image_id:'sha256:'+'c'.repeat(64),postgres_version_num:180001,migrations:[{version:'0001',checksum:'d'.repeat(64)}],source_project:'studio-t04',source_commit_provenance:'operator_declared'};
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'studio-verify-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const identity=join(root,'identity'),out=join(root,'out'),work=join(root,'work'),assets=join(root,'assets');
  for(const p of [out,work,assets])await mkdir(p,{mode:0o700});
  execFileSync('age-keygen',['-o',identity],{stdio:['ignore','ignore','pipe']});
  const recipient=execFileSync('age-keygen',['-y',identity],{encoding:'utf8'}).trim();
  await mkdir(join(assets,'folder'));await writeFile(join(assets,'folder','file'),'asset');
  const archive=execFileSync('tar',['--format=ustar','-cf','-','-C',assets,'.']);
  async function bundle(tar=archive,db=Buffer.from('PGDMP synthetic only'),prov=capture){
    const files={'database.dump':db,'assets.tar':tar};
    const path=await writeEncryptedBackup({root:out,recipient,metadata,capture:{...prov,recipient_sha256:digest(recipient),custody_id:'synthetic',database_bytes:'1024'},source:async n=>({stream:Readable.from([files[n]]),done:Promise.resolve()}),verifyQuiescence:async()=>{}});
    const manifestSha256=createHash('sha256').update(await readFile(join(path,'manifest.json.age'))).digest('hex');
    const recipientPin=digest(recipient);
    const {record:inventory,pin:inventoryPin}=await inventoryCandidate(path,{sourceCommit,schemaVersion,recipientPin,custodyId:'synthetic'});
    return {bundle:path,identity,workspaceRoot:work,manifestSha256,sourceCommit,schemaVersion,recipientPin,inventory,inventoryPin};
  }
  return {root,archive,bundle,identity,recipient};
}
function checksum(header){
  header.fill(32,148,156);
  const sum=header.reduce((a,b)=>a+b,0).toString(8).padStart(6,'0');
  header.write(sum+'\0 ',148,'ascii');
}
function mutate(archive,mutator){
  const copy=Buffer.from(archive);const h=copy.subarray(512,1024);mutator(h);checksum(h);return copy;
}
test('verified encrypted snapshot before callback and second pass',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  const result=await withVerifiedBundle(o,async ({envelope,decryptTo})=>{
    const chunks=[];await decryptTo('database.dump',new Writable({write(c,_e,cb){chunks.push(c);cb();}}));
    assert.equal(Buffer.concat(chunks).toString(),'PGDMP synthetic only');
    return envelope.capture.source_project;
  });assert.equal(result,'studio-t04');
});
test('rejects wrong inventory, wrong release, missing marker and bad dump before callback',async t=>{
  const f=await fixture(t);const o=await f.bundle();const never=()=>assert.fail('callback reached');
  await assert.rejects(withVerifiedBundle({...o,manifestSha256:'0'.repeat(64)},never),/inventory/);
  await assert.rejects(withVerifiedBundle({...o,schemaVersion:'0002'},never),/inventory/);
  await unlink(join(o.bundle,'COMPLETE'));await assert.rejects(withVerifiedBundle(o,never),/Incomplete/);
  await assert.rejects(withVerifiedBundle(await f.bundle(f.archive,Buffer.from('bad')),never),/custom dump/);
});
test('rejects tampered encrypted payload and invalid provenance before callback',async t=>{
  const f=await fixture(t);const o=await f.bundle();const never=()=>assert.fail('callback reached');
  const p=join(o.bundle,'database.dump.age'),b=await readFile(p);b[b.length-1]^=1;await writeFile(p,b);
  await assert.rejects(withVerifiedBundle(o,never));
  await assert.rejects(withVerifiedBundle(await f.bundle(f.archive,Buffer.from('PGDMP'),{...capture,postgres_version_num:170000}),never),/provenance/);
});
test('USTAR validator rejects traversal, symlinks, special modes, truncation and trailing data',async t=>{
  const f=await fixture(t);
  const good=new AssetTarValidator();for(let i=0;i<f.archive.length;i+=137)good.update(f.archive.subarray(i,i+137));assert.equal(good.finish(),2);
  const bad=[
    mutate(f.archive,h=>{h.fill(0,0,100);h.write('../escape');}),
    mutate(f.archive,h=>{h[156]=50;}),
    mutate(f.archive,h=>{h.write('0004755\0',100);}),
    mutate(f.archive,h=>{h[124]|=0x80;}),
    f.archive.subarray(0,1536),
    Buffer.concat([f.archive,Buffer.alloc(512,65)])
  ];
  for(const b of bad){const v=new AssetTarValidator();assert.throws(()=>{v.update(b);v.finish();});}
  const o=await f.bundle(bad[0]);await assert.rejects(withVerifiedBundle(o,()=>assert.fail('callback reached')),/Unsafe USTAR path/);
});

test('second import pass rejects replacement encrypted to the same public recipient',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  await assert.rejects(withVerifiedBundle(o,async ({decryptTo})=>{
    const snapshot=(await readdir(o.workspaceRoot)).find(n=>n.startsWith('studio-restore-verify-'));
    const replacement=execFileSync('age',['-e','-r',f.recipient],{input:Buffer.from('PGDMP replaced bytes')});
    await writeFile(join(o.workspaceRoot,snapshot,'database.dump.age'),replacement);
    await decryptTo('database.dump',new Writable({write(_c,_e,cb){cb();}}));
  }),/Backup payload (length|integrity) mismatch/);
});
test('recovery identity stays in memory, no disk copy, and operator path is not reopened',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  await withVerifiedBundle(o,async ({decryptTo})=>{
    const snapshot=(await readdir(o.workspaceRoot)).find(n=>n.startsWith('studio-restore-verify-'));
    assert.deepEqual((await readdir(join(o.workspaceRoot,snapshot))).sort(),['COMPLETE','assets.tar.age','database.dump.age','manifest.json.age']);
    await unlink(o.identity);
    const chunks=[];
    await decryptTo('database.dump',new Writable({write(c,_e,cb){chunks.push(c);cb();}}));
    assert.equal(Buffer.concat(chunks).toString(),'PGDMP synthetic only');
  });
});

test('unapproved recipient and inventory are rejected before restore',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  const never=()=>assert.fail('callback reached');
  await assert.rejects(withVerifiedBundle({...o,recipientPin:'f'.repeat(64)},never),/inventory/);
  await assert.rejects(withVerifiedBundle({...o,inventoryPin:'f'.repeat(64)},never),/inventory/);
  await assert.rejects(withVerifiedBundle({...o,inventory:{...o.inventory,state:'RESTORE_VERIFIED'}},never),/inventory/);
});
test('rejects symlinked identity and bundle payload',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  const {symlink,rename}=await import('node:fs/promises');
  const other=join(f.root,'other-identity');await symlink(o.identity,other);
  await assert.rejects(withVerifiedBundle({...o,identity:other},()=>assert.fail()),/link/);
  const p=join(o.bundle,'database.dump.age'),target=join(f.root,'moved');await rename(p,target);await symlink(target,p);
  await assert.rejects(withVerifiedBundle(o,()=>assert.fail()));
});

test('inventory records exact ciphertext sizes and cannot describe incomplete backup',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  const never=()=>assert.fail('callback reached');
  const inventory={...o.inventory,file_bytes:{...o.inventory.file_bytes,'database.dump.age':String(BigInt(o.inventory.file_bytes['database.dump.age'])+1n)}};
  await assert.rejects(withVerifiedBundle({...o,inventory,inventoryPin:inventoryDigest(inventory)},never),/inventory file size/);
  await unlink(join(o.bundle,'COMPLETE'));
  await assert.rejects(inventoryCandidate(o.bundle,{sourceCommit,schemaVersion,recipientPin:o.recipientPin,custodyId:'synthetic'}),/Incomplete/);
});
test('wrong native recovery identity fails approved recipient check',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  const wrong=join(f.root,'wrong');
  execFileSync('age-keygen',['-o',wrong],{stdio:['ignore','ignore','pipe']});
  await assert.rejects(withVerifiedBundle({...o,identity:wrong},()=>assert.fail('callback reached')),/approved fingerprint/);
});

test('legacy v1 marker, inventory and authenticated envelope cannot be restored',async t=>{
  const f=await fixture(t);const o=await f.bundle();
  const never=()=>assert.fail('callback reached');
  const inventory={...o.inventory,version:1};
  await assert.rejects(withVerifiedBundle({...o,inventory,inventoryPin:inventoryDigest(inventory)},never),/inventory/);
  const p=join(o.bundle,'manifest.json.age');
  const envelope=JSON.parse(execFileSync('age',['-d','-i',f.identity,p]));
  envelope.bundle_version=1;
  const old=execFileSync('age',['-e','-r',f.recipient],{input:JSON.stringify(envelope)});
  await writeFile(p,old);
  const {record,pin}=await inventoryCandidate(o.bundle,{sourceCommit,schemaVersion,recipientPin:o.recipientPin,custodyId:'synthetic'});
  await assert.rejects(withVerifiedBundle({...o,inventory:record,inventoryPin:pin,manifestSha256:record.manifest_sha256},never),/envelope version/);
  await writeFile(join(o.bundle,'COMPLETE'),'studio-backup-v1\n');
  await assert.rejects(inventoryCandidate(o.bundle,{sourceCommit,schemaVersion,recipientPin:o.recipientPin,custodyId:'synthetic'}),/Incomplete/);
  await assert.rejects(withVerifiedBundle({...o,inventory:record,inventoryPin:pin,manifestSha256:record.manifest_sha256},never),/Incomplete/);
});
