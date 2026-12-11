// Offline release planning; never logs in, pushes, pulls, builds or starts services.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { exact, hex, digest, commit, sha256, requireMatch, verifyCandidate } from './registry-candidate.mjs';
import { assessRisk, readApproval } from './registry-risk.mjs';
import { validateReleaseLock } from './registry-lock.mjs';
const ns=/^[a-z0-9][a-z0-9_-]{1,39}$/;
const semver=/^[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[1-9][0-9]*)?$/;
export async function planRelease(request) {
  requireMatch(exact(request,['format','namespace','release','source_commit','postgres_digest','runtime','dashboard'])&&
    request.format===1&&typeof request.namespace==='string'&&ns.test(request.namespace)&&typeof request.release==='string'&&semver.test(request.release)&&typeof request.source_commit==='string'&&commit.test(request.source_commit)&&typeof request.postgres_digest==='string'&&digest.test(request.postgres_digest),
    'Invalid release request');
  const result={};const risk={};
  for(const role of ['runtime','dashboard']){
    const r=request[role];
    requireMatch(exact(r,['directory','candidate_sha256','approval_file','approval_sha256'])&&typeof r.directory==='string'&&r.directory.length>0&&
      hex.test(r.candidate_sha256)&&((r.approval_file===null&&r.approval_sha256===null)||
      (typeof r.approval_file==='string'&&r.approval_file.length>0&&hex.test(r.approval_sha256))),'Invalid role request');
    const verified=await verifyCandidate(r.directory,r.candidate_sha256);
    requireMatch(verified.candidate.role===role&&verified.candidate.source_commit===request.source_commit,'Candidate role or source mismatch');
    risk[role]=assessRisk(verified,await readApproval(r.approval_file,r.approval_sha256),r.approval_sha256);
    requireMatch(risk[role].blocked===0,'Release blocked: '+role+' has '+risk[role].blocked+' unapproved findings');
    result[role]=verified.candidate;
  }
  requireMatch(result.runtime.ci_run_id===result.dashboard.ci_run_id&&result.runtime.ci_attempt===result.dashboard.ci_attempt&&
    result.runtime.pr_head===result.dashboard.pr_head&&result.runtime.manifest_digest!==result.dashboard.manifest_digest,'Candidates must be from the same run/attempt and distinct roles');
  const repository='docker.io/'+request.namespace+'/studio';
  const evidence=sha256(JSON.stringify({runtime:request.runtime.candidate_sha256,dashboard:request.dashboard.candidate_sha256,
    runtime_approval:risk.runtime.approval_sha256,dashboard_approval:risk.dashboard.approval_sha256}));
  const inventory=validateReleaseLock({format:2,release:request.release,source_commit:request.source_commit,platform:'linux/amd64',namespace:request.namespace,
    images:{runtime:repository+'@'+result.runtime.manifest_digest,dashboard:repository+'@'+result.dashboard.manifest_digest,
      postgres:'docker.io/library/postgres@'+request.postgres_digest},validation:{ci_run_id:result.runtime.ci_run_id,evidence_sha256:evidence}});
  const tags=Object.fromEntries(['runtime','dashboard'].map(role=>[role,repository+':'+role+'-'+request.release+'-'+request.source_commit.slice(0,12)]));
  return {status:'OFFLINE_PLAN_ONLY',inventory,tags,risk,publication_authorized:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const [path,pin,...rest]=process.argv.slice(2);
    requireMatch(path&&hex.test(pin)&&!rest.length,'Usage: registry-release-plan.mjs REQUEST OWNER_APPROVED_REQUEST_SHA256');
    const bytes=await readFile(path);
    requireMatch(bytes.length<=32768&&sha256(bytes)===pin,'Release request pin mismatch');
    console.log(JSON.stringify(await planRelease(JSON.parse(bytes)),null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
