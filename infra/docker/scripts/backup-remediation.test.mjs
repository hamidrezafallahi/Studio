import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,writeFile,rename,symlink,link,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stableOpen,readStable,hashOpened } from './backup-stable-file.mjs';
import { checkFreeBytes,checkSize,MAX_PAYLOAD,RESERVE,recoveryRequired } from './backup-limits.mjs';
import { createRecoveryJournal,readRecoveryJournal,stopRecoveryNamespace,recordStopped } from './backup-recovery-journal.mjs';
import { expectedAssets,assetArchiveVerifier } from './backup-assets.mjs';
import { normalizeSchema,assertReviewedMigrationHistory,assertArticleCommitmentContract } from './backup-schema-security.mjs';

test('stable descriptor detects replacement/in-place mutation and rejects linked input',async t=>{
  const root=await mkdtemp(join(tmpdir(),'studio-stable-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const p=join(root,'input');await writeFile(p,'original',{mode:0o600});
  const f=await stableOpen(p,64n);
  try{
    const pin=await hashOpened(f);assert.equal(pin.length,64);
    await rename(p,join(root,'original'));await writeFile(p,'replaced',{mode:0o600});
    const b=Buffer.alloc(8);await f.h.read(b,0,8,0);assert.equal(b.toString(),'original');
    await writeFile(join(root,'original'),'modified');
    await assert.rejects(f.unchanged(),/changed/);
  }finally{await f.h.close();}
  await symlink(p,join(root,'sym'));await assert.rejects(readStable(join(root,'sym'),64n));
  await link(p,join(root,'hard'));await assert.rejects(readStable(p,64n),/regular/);
});
test('capacity/size policies fail closed and allow reviewed bounds',()=>{
  assert.throws(()=>checkFreeBytes(RESERVE,1n),/capacity/);
  checkFreeBytes(RESERVE+1n,1n);
  assert.throws(()=>checkSize(MAX_PAYLOAD+1n),/size limit/);
  assert.equal(recoveryRequired('100','200'),600n);
});
test('scoped content-addressed asset inventory rejects wrong keys or conflicting sizes',()=>{
  const workspace_id='a'.repeat(8)+'-aaaa-aaaa-aaaa-'+'a'.repeat(12),brand_id='b'.repeat(8)+'-bbbb-bbbb-bbbb-'+'b'.repeat(12);
  const checksum='c'.repeat(64),id='d'.repeat(8)+'-dddd-dddd-dddd-'+'d'.repeat(12);
  const row={workspace_id,brand_id,checksum,id,byte_size:'10',storage_key:workspace_id+'/'+brand_id+'/cc/'+checksum};
  assert.equal(expectedAssets([row]).size,1);
  assert.throws(()=>expectedAssets([{...row,storage_key:'../escape'}]),/storage key/);
  assert.throws(()=>expectedAssets([row,{...row,byte_size:'11'}]),/Conflicting/);
});
test('durable recovery journal starts unverified and namespace stop rejects wrong container',async t=>{
  const root=await mkdtemp(join(tmpdir(),'studio-journal-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const project='studio-t04-restore-'+'a'.repeat(32);
  const j=await createRecoveryJournal(root,project,'b'.repeat(64));
  assert.equal((await readRecoveryJournal(root,project)).state,'RECOVERY_IN_PROGRESS');
  await j.set('RESTORE_VERIFIED');
  const verified=await readRecoveryJournal(root,project);
  assert.equal(verified.state,'RESTORE_VERIFIED');
  await recordStopped(root,verified,true);
  const stopped=await readRecoveryJournal(root,project);
  assert.equal(stopped.state,'QUARANTINED_STOPPED');
  assert.equal(stopped.verification,'STRUCTURAL_RESTORE_VERIFIED');
  let stops=0;
  const fake=async args=>{if(args[0]==='ps')return args.includes('{{.ID}} {{.Names}}')?'c'.repeat(64)+' '+project+'-postgres':'c'.repeat(64);if(args[0]==='inspect')return JSON.stringify({name:'/studio-t04-worker',label:project,network:'none',restart:'no'});if(args[0]==='stop')stops++;};
  await assert.rejects(stopRecoveryNamespace(fake,project),/Unexpected recovery namespace/);
  assert.equal(stops,0);
  assert.equal(normalizeSchema('x\n\\restrict abc\nGRANT SELECT;\n\\unrestrict abc'),'x\nGRANT SELECT;');
});

test('archive verification rejects exceeding configured byte ceiling',()=>{
  const v=assetArchiveVerifier([],2n);
  assert.throws(()=>v.update(Buffer.alloc(3)),/size limit/);
});
test('CI and current runbook retain the narrow recovery gate contract',async()=>{
  const root=new URL('../../../',import.meta.url);
  const workflow=await readFile(new URL('.github/workflows/t04-backup.yml',root),'utf8');
  for(const entry of ['ubuntu-26.04','26.4.0','age=1.2.1-1build1','packages/data/migrations/**','packages/data/src/migrate.ts','packages/media/src/store.ts','packages/security/src/vault.ts','infra/docker/compose.yml','infra/docker/Dockerfile','backup-remediation.test.mjs','backup-capture.integration.mjs','workflow_dispatch','persist-credentials: false'])
    assert.ok(workflow.includes(entry),'missing targeted CI contract: '+entry);
  const integration=await readFile(new URL('infra/docker/scripts/backup-capture.integration.mjs',root),'utf8');
  assert.match(integration,/postgres@sha256:[a-f0-9]{64}/);
  const runbook=await readFile(new URL('docs/implementation/T04-DISASTER-RECOVERY-RUNBOOK.md',root),'utf8');
  for(const entry of ['BACKUP_COMPLETED','RESTORE_VERIFIED','QUARANTINE_STOP_FAILED','--stop-interrupted','APPROVED_RECIPIENT_SHA256','INVENTORY_SHA256','--disposable-only','--maintenance-confirmed','operational_acceptance:false','NOLOGIN','No automatic replay'])
    assert.ok(runbook.includes(entry),'missing operational contract: '+entry);
});

test('0008 structural receipt guard rejects unsupported schemas and missing or invalid markers',async()=>{
  await assert.rejects(assertReviewedMigrationHistory([{version:'0007'}]),/reviewed schema 0008/);
  await assert.rejects(assertReviewedMigrationHistory([{version:'0009'}]),/reviewed schema 0008/);
  await assert.rejects(assertArticleCommitmentContract(async()=> '0','synthetic'),/trigger missing or disabled/);
  await assert.rejects(assertArticleCommitmentContract(async(_pg,sql)=>sql.includes('pg_trigger')?'1':'1','synthetic'),/Invalid stored article receipt commitment/);
  await assertArticleCommitmentContract(async(_pg,sql)=>sql.includes('pg_trigger')?'1':'0','synthetic');
});
