// Verify a trusted inventory pin and a private encrypted snapshot before any restore.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { lstat, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { childExit } from './backup-encrypted.mjs';
import { BUNDLE_VERSION, COMPLETE_MARKER } from './backup-format.mjs';
import { validateManifest } from './backup-manifest.mjs';
import { payloadVerifier, verifyingStream } from './backup-payload.mjs';
import { privateRoot } from './backup-private-root.mjs';
import { stableOpen, readStable, openDirectory,hashOpened } from './backup-stable-file.mjs';
import { MAX_CIPHERTEXT, MAX_PAYLOAD, requireCapacity, abortDeadline, checkSize } from './backup-limits.mjs';
import { approvedRecipient, validateInventory,bundleNames as names,fileLimit } from './backup-trust.mjs';

const hex=/^[a-f0-9]{64}$/;
const exact=(v,ks)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
function inside(parent,child){const p=relative(parent,child);return p===''||(!isAbsolute(p)&&p!=='..'&&!p.startsWith('..'+sep));}
function validateEnvelope(e,expected){
  if(!exact(e,['bundle_version','manifest','capture'])||e.bundle_version!==BUNDLE_VERSION)throw new Error('Unsupported or invalid backup envelope version');
  validateManifest(e.manifest);
  const m=e.manifest.metadata,c=e.capture;
  if(m.source_commit!==expected.sourceCommit||m.schema_version!==expected.schemaVersion)throw new Error('Unexpected backup revision or schema');
  if(!exact(c,['runtime_image_id','postgres_image_id','postgres_version_num','migrations','source_project','source_commit_provenance','recipient_sha256','custody_id','database_bytes'])
    ||!/^sha256:[a-f0-9]{64}$/.test(c.runtime_image_id)||!/^sha256:[a-f0-9]{64}$/.test(c.postgres_image_id)
    ||!Number.isInteger(c.postgres_version_num)||Math.floor(c.postgres_version_num/10000)!==18
    ||!/^studio-t04(?:-backup-test-[a-z0-9]{8,32})?$/.test(c.source_project)
    ||c.source_commit_provenance!=='operator_declared'||c.recipient_sha256!==expected.recipientPin||c.custody_id!==expected.custodyId||typeof c.database_bytes!=='string'||!/^[1-9][0-9]{0,19}$/.test(c.database_bytes)||BigInt(c.database_bytes)>MAX_PAYLOAD
    ||!Array.isArray(c.migrations)||!c.migrations.length||c.migrations.some((x,i)=>!exact(x,['version','checksum'])
      ||x.version!==String(i+1).padStart(4,'0')||typeof x.checksum!=='string'||!hex.test(x.checksum))
    ||c.migrations.at(-1).version!==m.schema_version)throw new Error('Invalid backup provenance');
}
async function consume(dir,identity,name,fn,signal,expectedCiphertextSha){
  if(!['manifest.json','database.dump','assets.tar'].includes(name))throw new Error('Invalid encrypted payload name');
  // age v1.2.1 supports -i - with ciphertext provided as a file argument.
  // Never persist a second plaintext copy of the recovery identity.
  const f=await stableOpen(join(dir,name+'.age'),name==='manifest.json'?2n*1024n**2n:MAX_CIPHERTEXT);
  try{
    const deadline=abortDeadline(signal);
    if(expectedCiphertextSha&&await hashOpened(f,deadline)!==expectedCiphertextSha)throw new Error('Backup inventory digest mismatch');
    const child=spawn('age',['-d','-i','-','/proc/self/fd/3'],{stdio:['pipe','pipe','ignore',f.h.fd],signal:deadline,killSignal:'SIGKILL',windowsHide:true});
    const tasks=[childExit(child,'age decryption'),pipeline(Readable.from([identity]),child.stdin,{signal:deadline}),Promise.resolve().then(()=>fn(child.stdout))];
    try{const result=(await Promise.all(tasks))[2];await f.unchanged();return result;}
    catch(e){child.stdin.destroy();child.stdout.destroy();child.kill('SIGKILL');await Promise.allSettled(tasks);throw e;}
  }finally{await f.h.close();}
}
async function readEnvelope(dir,identity,signal,manifestSha256){
  const data=await consume(dir,identity,'manifest.json',async stream=>{
    const chunks=[];let bytes=0;
    for await(const c of stream){bytes+=c.length;if(bytes>1024*1024)throw new Error('Manifest too large');chunks.push(c);}
    return Buffer.concat(chunks);
  },signal,manifestSha256);
  return JSON.parse(data.toString('utf8'));
}
// Callback is invoked only after complete authenticated decryption and checks.
// The callback may stream a second pass from the exclusively owned encrypted snapshot.
export async function withVerifiedBundle(options,callback){
  const {bundle,identity:identityInput,workspaceRoot,manifestSha256,sourceCommit,schemaVersion,inventory,inventoryPin,recipientPin}=options;
  const signal=abortDeadline(options.signal);
  validateInventory(inventory,inventoryPin,{bundle,manifestSha256,sourceCommit,schemaVersion,recipientPin});
  if(typeof callback!=='function'||typeof manifestSha256!=='string'||!hex.test(manifestSha256)
    ||typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)
    ||typeof schemaVersion!=='string'||!/^\d{4}$/.test(schemaVersion))throw new Error('Trusted inventory digest and expected release required');
  if(!(await lstat(bundle)).isDirectory())throw new Error('Backup directory required');
  const src=await realpath(bundle),root=await privateRoot(workspaceRoot),identity=await realpath(identityInput);
  const repo=await realpath(fileURLToPath(new URL('../../../',import.meta.url)));
  if(inside(repo,root)||inside(repo,identity)||inside(src,root)||inside(src,identity))throw new Error('Use external, separate private recovery paths');
  if((await lstat(identityInput)).isSymbolicLink())throw new Error('Invalid recovery identity link');
  // Native age identity only; do not permit plugin/SSH/interactive identity dispatch.
  if(process.env.STUDIO_SECRETS_DIR){
    const secrets=await realpath(process.env.STUDIO_SECRETS_DIR);
    if(inside(secrets,root)||inside(root,secrets))throw new Error('Recovery workspace and Studio secrets must be separate');
  }
  const sourceDir=await openDirectory(bundle);
  let dir,key,snapshotDir;
  try{
    if(JSON.stringify((await readdir(sourceDir.path)).sort())!==JSON.stringify(names))throw new Error('Incomplete or unexpected backup files');
    dir=await mkdtemp(join(root,'studio-restore-verify-'));
    snapshotDir=await openDirectory(dir);
    key=await readStable(identityInput,65536n,{privateFile:true});
    if(key.length>64*1024||key.some(b=>b>127))throw new Error('Invalid recovery identity');
    const lines=key.toString('ascii').split(/\r?\n/).filter(x=>x&&!x.startsWith('#'));
    if(lines.length!==1||!/^AGE-SECRET-KEY-1[023456789ACDEFGHJKLMNPQRSTUVWXYZ]{58}$/.test(lines[0]))
      throw new Error('Native age recovery identity required');
    // Keep the validated identity in process memory until all passes finish.
    // No disk copy, environment variable or argv contains the key.
    const child=spawn('age-keygen',['-y'],{stdio:['pipe','pipe','ignore'],signal,killSignal:'SIGKILL'});
    const tasks=[childExit(child,'age recipient derivation'),pipeline(Readable.from([key]),child.stdin,{signal}), (async()=>{let value='';for await(const chunk of child.stdout){value+=chunk.toString('ascii');if(value.length>256)throw new Error('Invalid recipient');}return value.trim();})()];
    try{approvedRecipient((await Promise.all(tasks))[2],recipientPin);}
    catch(e){child.kill('SIGKILL');await Promise.allSettled(tasks);throw e;}
    const total=names.reduce((sum,n)=>sum+BigInt(inventory.file_bytes[n]),0n);
    await requireCapacity(root,total);
    for(const n of names){
      const f=await stableOpen(join(sourceDir.path,n),fileLimit(n));
      try{
        if(f.before.size.toString()!==inventory.file_bytes[n])throw new Error('Backup inventory file size mismatch');
        await requireCapacity(root,f.before.size);
        let count=0n;
        const input=f.h.createReadStream({autoClose:false,start:0,end:Number(f.before.size)-1});
        input.on('data',c=>{count+=BigInt(c.length);});
        await pipeline(input,createWriteStream(join(snapshotDir.path,n),{flags:'wx',mode:0o600}),{signal});
        await f.unchanged();
        if(count!==f.before.size)throw new Error('Backup input truncated');
      }finally{await f.h.close();}
    }
    if((await readStable(join(snapshotDir.path,'COMPLETE'),64n)).toString('utf8')!==COMPLETE_MARKER)throw new Error('Incomplete backup');
    const envelope=await readEnvelope(snapshotDir.path,key,signal,manifestSha256);
    validateEnvelope(envelope,{sourceCommit,schemaVersion,recipientPin,custodyId:inventory.custody_id});
    for(const f of envelope.manifest.files){
      checkSize(BigInt(f.bytes),MAX_PAYLOAD);
      await consume(snapshotDir.path,key,f.name,async stream=>{
        const verifier=payloadVerifier(f.name,f);
        for await(const chunk of stream)verifier.update(chunk);
        verifier.finish();
      },signal);
    }
    // Bind the import pass to the already pinned manifest as well. If it
    // fails, the caller must quarantine the destination; streamed data may
    // already have reached the disposable target.
    const expected=new Map(envelope.manifest.files.map(f=>[f.name,Object.freeze({...f})]));
    const decryptTo=(name,destination)=>{
      const f=expected.get(name);
      if(!f)throw new Error('Unsupported restore payload');
      return consume(snapshotDir.path,key,name,stream=>pipeline(stream,verifyingStream(name,f),destination,{signal}),signal);
    };
    signal.throwIfAborted();
    return await callback({envelope,decryptTo});
  }finally{key?.fill(0);await sourceDir.h.close();await snapshotDir?.h.close();if(dir)await rm(dir,{recursive:true,force:true});}
}
