// Verify a trusted inventory pin and a private encrypted snapshot before any restore.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { copyFile, lstat, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { childExit } from './backup-encrypted.mjs';
import { validateManifest } from './backup-manifest.mjs';
import { payloadVerifier, verifyingStream } from './backup-payload.mjs';
import { privateRoot } from './backup-private-root.mjs';

const names=['COMPLETE','assets.tar.age','database.dump.age','manifest.json.age'];
const hex=/^[a-f0-9]{64}$/;
const exact=(v,ks)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
function inside(parent,child){const p=relative(parent,child);return p===''||(!isAbsolute(p)&&p!=='..'&&!p.startsWith('..'+sep));}
async function regular(path,max){
  const s=await lstat(path);
  if(!s.isFile()||s.nlink!==1||s.size<=0||(max&&s.size>max))throw new Error('Invalid backup or identity file');
  return s;
}
async function sha256(path){const h=createHash('sha256');for await(const c of createReadStream(path))h.update(c);return h.digest('hex');}
function validateEnvelope(e,expected){
  if(!exact(e,['bundle_version','manifest','capture'])||e.bundle_version!==1)throw new Error('Invalid backup envelope');
  validateManifest(e.manifest);
  const m=e.manifest.metadata,c=e.capture;
  if(m.source_commit!==expected.sourceCommit||m.schema_version!==expected.schemaVersion)throw new Error('Unexpected backup revision or schema');
  if(!exact(c,['runtime_image_id','postgres_image_id','postgres_version_num','migrations','source_project','source_commit_provenance'])
    ||!/^sha256:[a-f0-9]{64}$/.test(c.runtime_image_id)||!/^sha256:[a-f0-9]{64}$/.test(c.postgres_image_id)
    ||!Number.isInteger(c.postgres_version_num)||Math.floor(c.postgres_version_num/10000)!==18
    ||!/^studio-t04(?:-backup-test-[a-z0-9]{8,32})?$/.test(c.source_project)
    ||c.source_commit_provenance!=='operator_declared'
    ||!Array.isArray(c.migrations)||!c.migrations.length||c.migrations.some((x,i)=>!exact(x,['version','checksum'])
      ||x.version!==String(i+1).padStart(4,'0')||typeof x.checksum!=='string'||!hex.test(x.checksum))
    ||c.migrations.at(-1).version!==m.schema_version)throw new Error('Invalid backup provenance');
}
async function consume(dir,identity,name,fn){
  if(!['manifest.json','database.dump','assets.tar'].includes(name))throw new Error('Invalid encrypted payload name');
  // age v1.2.1 supports -i - with ciphertext provided as a file argument.
  // Never persist a second plaintext copy of the recovery identity.
  const child=spawn('age',['-d','-i','-',join(dir,name+'.age')],{stdio:['pipe','pipe','ignore'],windowsHide:true});
  const tasks=[childExit(child,'age decryption'),pipeline(Readable.from([identity]),child.stdin),Promise.resolve().then(()=>fn(child.stdout))];
  try {return (await Promise.all(tasks))[2];}
  catch(e){child.stdin.destroy();child.stdout.destroy();child.kill();await Promise.allSettled(tasks);throw e;}
}
async function readEnvelope(dir,identity){
  const data=await consume(dir,identity,'manifest.json',async stream=>{
    const chunks=[];let bytes=0;
    for await(const c of stream){bytes+=c.length;if(bytes>1024*1024)throw new Error('Manifest too large');chunks.push(c);}
    return Buffer.concat(chunks);
  });
  return JSON.parse(data.toString('utf8'));
}
// Callback is invoked only after complete authenticated decryption and checks.
// The callback may stream a second pass from the exclusively owned encrypted snapshot.
export async function withVerifiedBundle(options,callback){
  const {bundle,identity:identityInput,workspaceRoot,manifestSha256,sourceCommit,schemaVersion}=options;
  if(typeof callback!=='function'||typeof manifestSha256!=='string'||!hex.test(manifestSha256)
    ||typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)
    ||typeof schemaVersion!=='string'||!/^\d{4}$/.test(schemaVersion))throw new Error('Trusted inventory digest and expected release required');
  if(!(await lstat(bundle)).isDirectory())throw new Error('Backup directory required');
  await regular(identityInput,64*1024);
  const src=await realpath(bundle),root=await privateRoot(workspaceRoot),identity=await realpath(identityInput);
  const repo=await realpath(fileURLToPath(new URL('../../../',import.meta.url)));
  if(inside(repo,root)||inside(repo,identity)||inside(src,root)||inside(src,identity))throw new Error('Use external, separate private recovery paths');
  const identityStat=await regular(identity,64*1024);
  if(process.platform!=='win32'&&(identityStat.mode&0o077)!==0)throw new Error('Recovery identity permissions too broad');
  // Native age identity only; do not permit plugin/SSH/interactive identity dispatch.
  if(process.env.STUDIO_SECRETS_DIR){
    const secrets=await realpath(process.env.STUDIO_SECRETS_DIR);
    if(inside(secrets,root)||inside(root,secrets))throw new Error('Recovery workspace and Studio secrets must be separate');
  }
  if(JSON.stringify((await readdir(src)).sort())!==JSON.stringify(names))throw new Error('Incomplete or unexpected backup files');
  const dir=await mkdtemp(join(root,'studio-restore-verify-'));
  let key;
  try{
    key=await readFile(identity);
    if(key.length>64*1024||key.some(b=>b>127))throw new Error('Invalid recovery identity');
    const lines=key.toString('ascii').split(/\r?\n/).filter(x=>x&&!x.startsWith('#'));
    if(lines.length!==1||!/^AGE-SECRET-KEY-1[023456789ACDEFGHJKLMNPQRSTUVWXYZ]{58}$/.test(lines[0]))
      throw new Error('Native age recovery identity required');
    // Keep the validated identity in process memory until all passes finish.
    // No disk copy, environment variable or argv contains the key.
    for(const n of names){
      await regular(join(src,n),n==='COMPLETE'?64:n==='manifest.json.age'?2*1024*1024:undefined);
      await copyFile(join(src,n),join(dir,n),constants.COPYFILE_EXCL);
    }
    if(await readFile(join(dir,'COMPLETE'),'utf8')!=='studio-backup-v1\n')throw new Error('Incomplete backup');
    if(await sha256(join(dir,'manifest.json.age'))!==manifestSha256)throw new Error('Backup inventory digest mismatch');
    const envelope=await readEnvelope(dir,key);
    validateEnvelope(envelope,{sourceCommit,schemaVersion});
    for(const f of envelope.manifest.files){
      await consume(dir,key,f.name,async stream=>{
        const verifier=payloadVerifier(f.name,f);
        for await(const chunk of stream)verifier.update(chunk);
        verifier.finish();
      });
    }
    // Bind the import pass to the already pinned manifest as well. If it
    // fails, the caller must quarantine the destination; streamed data may
    // already have reached the disposable target.
    const expected=new Map(envelope.manifest.files.map(f=>[f.name,Object.freeze({...f})]));
    const decryptTo=(name,destination)=>{
      const f=expected.get(name);
      if(!f)throw new Error('Unsupported restore payload');
      return consume(dir,key,name,stream=>pipeline(stream,verifyingStream(name,f),destination));
    };
    return await callback({envelope,decryptTo});
  }finally{key?.fill(0);await rm(dir,{recursive:true,force:true});}
}
