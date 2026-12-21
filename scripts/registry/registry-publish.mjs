// Owner-operated Linux release command. No CI publishing, no build, no service startup.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm, stat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exact, hex, sha256, requireMatch, verifyCandidate, fileHash } from '../../infra/docker/scripts/registry-candidate.mjs';
import { evaluate } from '../../infra/docker/scripts/registry-scan-gate.mjs';
import { assessRisk, readApproval } from '../../infra/docker/scripts/registry-risk.mjs';
import { planRelease } from '../../infra/docker/scripts/registry-release-plan.mjs';
const exec=promisify(execFile);
const roles=['runtime','dashboard'];
const duration=86400000;
const utc=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
function time(v) {
  requireMatch(typeof v==='string'&&utc.test(v),'Invalid publication timestamp');
  const t=Date.parse(v);
  requireMatch(Number.isFinite(t)&&new Date(t).toISOString().replace('.000Z','Z')===v,'Invalid publication date');
  return t;
}
export function validateAuthorization(bytes,pin,requestPin,now=Date.now()) {
  requireMatch(Buffer.isBuffer(bytes)&&bytes.length<=16384&&typeof pin==='string'&&hex.test(pin)&&sha256(bytes)===pin,'Independent publication authorization pin mismatch');
  const a=JSON.parse(bytes);
  requireMatch(exact(a,['format','request_sha256','approved_by','approved_at','expires_at','vendor_reviewed_at','scope','private_repository_confirmed','exclusive_writer_or_immutable_tags_confirmed','license_review_confirmed','isolated_runner_confirmed'])&&
    a.format===1&&typeof requestPin==='string'&&hex.test(requestPin)&&a.request_sha256===requestPin&&
    typeof a.approved_by==='string'&&a.approved_by.trim()===a.approved_by&&a.approved_by.length>0&&a.approved_by.length<=128&&
    a.scope==='PRIVATE_REGISTRY_ONLY_NO_DEPLOY'&&a.private_repository_confirmed===true&&
    a.exclusive_writer_or_immutable_tags_confirmed===true&&a.license_review_confirmed===true&&a.isolated_runner_confirmed===true,
    'Missing separate publication authorization or prerequisites');
  const start=time(a.approved_at),end=time(a.expires_at),review=time(a.vendor_reviewed_at);
  requireMatch(review<=start&&start<=now&&now<end&&end-start<=duration&&now-review<=duration,
    'Publication authorization or vendor review expired/future dated');
  return a;
}
export function verifyFreshReport(previous,fresh,candidate) {
  const name='studio-'+candidate.role+':registry-ci';
  evaluate(previous,candidate.image_id,name);evaluate(fresh,candidate.image_id,name);
  function entries(report) {
    const map=new Map();
    for(const result of report.Results)for(const v of result.Vulnerabilities??[]){
      if(!['HIGH','CRITICAL'].includes(v.Severity))continue;
      requireMatch(typeof v.PkgName==='string'&&typeof v.InstalledVersion==='string'&&
        (v.FixedVersion==null||typeof v.FixedVersion==='string'),'Malformed fresh finding');
      const key=JSON.stringify([result.Class,result.Type,result.Target,v.VulnerabilityID,v.PkgName,v.InstalledVersion,v.Severity]);
      requireMatch(!map.has(key),'Duplicate finding');
      map.set(key,(v.FixedVersion??'').trim());
    }
    return map;
  }
  const old=entries(previous),next=entries(fresh);
  requireMatch(old.size===next.size&&[...next].every(([k,f])=>old.has(k)&&old.get(k)===f&&f===''),
    'New, changed, removed or newly fixable High/Critical finding: review required');
  // A clean/changed report also needs review; never synthesize an approval.
  return next.size;
}
export function tagState(tags,fullTag) {
  requireMatch(typeof fullTag==='string'&&/^docker\.io\/[a-z0-9][a-z0-9_-]{1,39}\/studio:[a-z0-9.-]+$/.test(fullTag)&&
    tags&&Array.isArray(tags.Tags)&&tags.Tags.every(x=>typeof x==='string'),'Invalid registry tag listing');
  return tags.Tags.includes(fullTag.slice(fullTag.lastIndexOf(':')+1));
}
async function run(program,args,{env=process.env,timeout=600000}={}){
  try{return (await exec(program,args,{encoding:'buffer',maxBuffer:32*1024*1024,timeout,env})).stdout;}
  catch{throw Error(program+' command failed; stop and inspect on the private runner');}
}
async function privatePath(path,kind){
  requireMatch(typeof path==='string'&&isAbsolute(path),'Use absolute private paths');
  const resolved=await realpath(path),s=await stat(resolved);
  requireMatch(resolved===path&&s.uid===process.getuid()&&(s.mode&0o077)===0&&
    (kind==='dir'?s.isDirectory():s.isFile()),'Private path must be owner-only, canonical and correct type');
  return resolved;
}
async function readPinned(path,pin,max){
  const b=await readFile(path);
  requireMatch(typeof pin==='string'&&hex.test(pin)&&b.length<=max&&sha256(b)===pin,'Independent file pin mismatch');
  return b;
}
async function rawDigest(uri,auth){
  const args=['inspect','--raw'];
  if(auth)args.push('--authfile',auth,'--tls-verify=true');
  return 'sha256:'+sha256(await run('skopeo',[...args,uri]));
}
async function verifyRemote(tag,ref,auth){
  const d=ref.split('@')[1];
  requireMatch(await rawDigest('docker://'+tag,auth)===d&&await rawDigest('docker://'+ref,auth)===d,'Remote manifest digest mismatch');
}
async function freshCheck(request,verified,work){
  // Use only trusted installed tools, local Docker engine and a fresh isolated Trivy DB.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('TRIVY_')&&!k.startsWith('DOCKER_')));
  env.DOCKER_HOST='unix:///var/run/docker.sock';
  const docker=(args)=>run('docker',args,{env});
  const trivy=(args)=>run('trivy',args,{env});
  const version=(await trivy(['--version'])).toString();
  requireMatch(/^Version:\s*0\.77\.0\s*$/m.test(version),'Use verified Trivy v0.77.0');
  const conf=join(work,'trivy.yaml'),ignore=join(work,'ignore'),cache=join(work,'cache');
  await writeFile(conf,'{}\n',{mode:0o600,flag:'wx'});
  await writeFile(ignore,'',{mode:0o600,flag:'wx'});
  const opts=['--config',conf,'--cache-dir',cache,'image'];
  await trivy([...opts,'--download-db-only']);
  for(const role of roles){
    const c=verified[role].candidate,tag='studio-'+role+':registry-ci',archive=join(request[role].directory,'candidate.oci.tar');
    requireMatch(await fileHash(archive)===c.archive_sha256,'Archive changed before fresh scan');
    await docker(['load','--input',archive]);
    await docker(['tag',c.manifest_digest,tag]);
    requireMatch((await docker(['image','inspect','--format','{{.Id}}',tag])).toString().trim()===c.image_id,'Loaded archive identity mismatch');
    const report=join(work,role+'-fresh.json');
    await trivy([...opts,'--image-src','docker','--skip-db-update','--ignorefile',ignore,'--ignore-unfixed=false','--scanners','vuln','--format','json','--output',report,tag]);
    await trivy([...opts,'--image-src','docker','--skip-db-update','--scanners','secret','--exit-code','1','--format','json','--output',join(work,role+'-secret.json'),tag]);
    const fresh=JSON.parse(await readFile(report,'utf8'));
    verifyFreshReport(verified[role].report,fresh,c);
    const r=request[role];
    requireMatch(assessRisk({...verified[role],report:fresh},await readApproval(r.approval_file,r.approval_sha256),r.approval_sha256).blocked===0,'Fresh scan not approved');
  }
}
async function main(){
  const [mode,requestPath,requestPin,authorizationPath,authorizationPin,authFile,output,...rest]=process.argv.slice(2);
  requireMatch(!rest.length&&['--check','--execute'].includes(mode)&&requestPath&&typeof requestPin==='string'&&hex.test(requestPin),
    'Usage: registry-publish.mjs --check REQUEST REQUEST_SHA256 | --execute REQUEST REQUEST_SHA256 PUBLICATION_AUTHORIZATION AUTHORIZATION_SHA256 AUTHFILE NEW_INVENTORY_FILE');
  requireMatch(process.platform==='linux'&&process.getuid()!==0,'Use an unprivileged isolated Linux release runner');
  await privatePath(requestPath,'file');
  const request=JSON.parse(await readPinned(requestPath,requestPin,32768));
  for(const role of roles){
    await privatePath(request[role].directory,'dir');
    if(request[role].approval_file!==null)await privatePath(request[role].approval_file,'file');
  }
  const plan=await planRelease(request);
  if(mode==='--check'){
    requireMatch(!authorizationPath&&!authorizationPin&&!authFile&&!output,'Check mode accepts no credentials or execution arguments');
    console.log(JSON.stringify(plan,null,2));return;
  }
  requireMatch(authorizationPath&&authorizationPin&&authFile&&output,'Missing independent publication authorization, credentials or output');
  await privatePath(authorizationPath,'file');await privatePath(authFile,'file');
  requireMatch(isAbsolute(output)&&resolve(output)===output,'Use absolute canonical output path');
  await privatePath(resolve(output,'..'),'dir');
  const authorization=await readPinned(authorizationPath,authorizationPin,16384);
  const checkAuth=()=>validateAuthorization(authorization,authorizationPin,requestPin);
  checkAuth();
  const verified={};
  for(const role of roles){
    verified[role]=await verifyCandidate(request[role].directory,request[role].candidate_sha256);
    requireMatch(await rawDigest('oci-archive:'+join(request[role].directory,'candidate.oci.tar'))===verified[role].candidate.manifest_digest,'Archive raw manifest mismatch');
  }
  const work=await mkdtemp(join(tmpdir(),'studio-registry-private-'));
  try{
    await freshCheck(request,verified,work);
    // Revalidate both owner approvals after scan, before network writes.
    const recheck=async()=>{
      checkAuth();
      const p=await planRelease(request);
      requireMatch(JSON.stringify(p.inventory)===JSON.stringify(plan.inventory),'Release inventory changed');
    };
    await recheck();
    const pg=plan.inventory.images.postgres;
    requireMatch(await rawDigest('docker://'+pg,authFile)===pg.split('@')[1],'Official PostgreSQL digest mismatch');
    const pgConfig=JSON.parse(await run('skopeo',['inspect','--config','--tls-verify=true','--authfile',authFile,'docker://'+pg]));
    requireMatch(pgConfig.os==='linux'&&pgConfig.architecture==='amd64'&&pgConfig.config?.Env?.includes('PG_MAJOR=18'),'Expected official PostgreSQL 18 linux/amd64 image config');
    const repository='docker.io/'+request.namespace+'/studio';
    const list=async()=>JSON.parse(await run('skopeo',['list-tags','--tls-verify=true','--authfile',authFile,'docker://'+repository]));
    // No ambiguous "not found" errors treated as empty repo; existing repo must support list-tags.
    const initial=await list();
    for(const role of roles)if(tagState(initial,plan.tags[role]))await verifyRemote(plan.tags[role],plan.inventory.images[role],authFile);
    for(const role of roles){
      await recheck();
      const c=verified[role].candidate,archive=join(request[role].directory,'candidate.oci.tar'),tag=plan.tags[role];
      requireMatch(await fileHash(archive)===c.archive_sha256,'Archive changed before publication');
      if(!tagState(await list(),tag)){
        // Owner must ensure exclusive writer or immutable tag policy; listing alone is not atomic.
        await run('skopeo',['copy','--preserve-digests','--dest-tls-verify=true','--dest-authfile',authFile,'oci-archive:'+archive,'docker://'+tag],{timeout:1200000});
      }
      await verifyRemote(tag,plan.inventory.images[role],authFile);
    }
    await recheck();
    for(const role of roles)await verifyRemote(plan.tags[role],plan.inventory.images[role],authFile);
    // Only after both exact remote manifests verify. Existing inventory never overwritten.
    const bytes=Buffer.from(JSON.stringify(plan.inventory,null,2)+'\n');
    await writeFile(output,bytes,{flag:'wx',mode:0o600});
    console.log(JSON.stringify({status:'BOTH_REMOTE_DIGESTS_VERIFIED',inventory_sha256:sha256(bytes),source_commit:plan.inventory.source_commit}));
  }finally{await rm(work,{recursive:true,force:true});}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{await main();}catch(e){console.error(e.message);process.exitCode=1;}
}
