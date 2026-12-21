// Release inventory is NOT a signature or approval. Operator supplies a trusted
// authenticated copy and independently approved digest before any use.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const hex=/^[0-9a-f]{64}$/;
const sha=/^[0-9a-f]{40}$/;
const namespace=/^[a-z0-9][a-z0-9_-]{1,39}$/;
function exact(value,keys){
  return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
}
export function validateReleaseLock(v){
  if(!exact(v,['format','release','source_commit','platform','namespace','images','validation'])||![1,2].includes(v.format)||
    typeof v.release!=='string'||!/^[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[1-9][0-9]*)?$/.test(v.release)||
    typeof v.source_commit!=='string'||!sha.test(v.source_commit)||v.platform!=='linux/amd64'||
    typeof v.namespace!=='string'||!namespace.test(v.namespace)||!exact(v.images,['runtime','dashboard','postgres'])||
    !exact(v.validation,['ci_run_id','evidence_sha256'])||
    typeof v.validation.ci_run_id!=='string'||!/^[1-9][0-9]{0,19}$/.test(v.validation.ci_run_id)||
    typeof v.validation.evidence_sha256!=='string'||!hex.test(v.validation.evidence_sha256))throw new Error('Invalid release inventory contract');
  const root='docker.io/'+v.namespace+'/studio';
  const expected={runtime:v.format===2?root:root+'-runtime',dashboard:v.format===2?root:root+'-dashboard',postgres:'docker.io/library/postgres'};
  for(const [role,prefix] of Object.entries(expected)){
    const ref=v.images[role];
    if(typeof ref!=='string'||!ref.startsWith(prefix+'@sha256:')||!hex.test(ref.slice(prefix.length+8)))
      throw new Error('Expected exact Docker Hub digest for '+role);
  }
  if(v.images.runtime.split('@')[1]===v.images.dashboard.split('@')[1])throw new Error('Runtime and dashboard digests must differ');
  return v;
}
export function verifyReleaseLock(bytes,approvedHash,expectedCommit){
  if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>16384||typeof approvedHash!=='string'||!hex.test(approvedHash)||typeof expectedCommit!=='string'||!sha.test(expectedCommit))
    throw new Error('Invalid inventory or independent pin');
  if(createHash('sha256').update(bytes).digest('hex')!==approvedHash)throw new Error('Release inventory hash mismatch');
  const lock=validateReleaseLock(JSON.parse(bytes.toString('utf8')));
  if(lock.source_commit!==expectedCommit)throw new Error('Release source revision mismatch');
  return lock;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const [path,pin,commit,...extra]=process.argv.slice(2);
    if(!path||extra.length)throw new Error('Usage: registry-lock.mjs INVENTORY APPROVED_FILE_SHA256 EXPECTED_COMMIT');
    const lock=verifyReleaseLock(await readFile(path),pin,commit);
    // This is a validation command, not shell code or a deploy command.
    console.log(JSON.stringify({status:'INVENTORY_VALIDATED',source_commit:lock.source_commit,platform:lock.platform,images:lock.images}));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
