// Release-side ONLY. The existing CI strict gate remains unchanged.
// An independently owner-approved hash is an external trust input, NOT a signature.
import { readFile } from 'node:fs/promises';
import { exact, hex, sha256, requireMatch, validateCandidate } from './registry-candidate.mjs';
import { evaluate } from './registry-scan-gate.mjs';
const date = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const cve = /^CVE-\d{4}-\d{4,}$/;
const token = /^[a-z0-9][a-z0-9+.-]*(?::[a-z0-9-]+)?$/;
const str=(v,max=2048)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const key=v=>JSON.stringify([v.target,v.cve,v.package,v.version,v.severity]);
function timestamp(v) {
  requireMatch(typeof v==='string'&&date.test(v),'Invalid UTC timestamp');
  const t=Date.parse(v);
  requireMatch(Number.isFinite(t)&&new Date(t).toISOString().replace('.000Z','Z')===v,'Invalid UTC date');
  return t;
}
export function assessRisk({candidate,report,pin},approvalBytes,approvalPin,now=Date.now()) {
  validateCandidate(candidate);
  const strict=evaluate(report,candidate.image_id,'studio-'+candidate.role+':registry-ci');
  if(approvalBytes==null){
    requireMatch(approvalPin==null,'Unexpected approval pin');
    return {blocked:strict.blocked,accepted:0,strict,approval_sha256:null};
  }
  requireMatch(Buffer.isBuffer(approvalBytes)&&approvalBytes.length<=262144&&
    typeof approvalPin==='string'&&hex.test(approvalPin)&&sha256(approvalBytes)===approvalPin,'Independent owner approval pin mismatch');
  const a=JSON.parse(approvalBytes);
  requireMatch(exact(a,['format','candidate_sha256','manifest_digest','approved_by','approved_at','expires_at','entries']) &&
    a.format===1&&hex.test(pin)&&a.candidate_sha256===pin&&a.manifest_digest===candidate.manifest_digest&&
    str(a.approved_by,128)&&Array.isArray(a.entries)&&a.entries.length>0&&a.entries.length<=512,'Invalid approval scope');
  const issued=timestamp(a.approved_at),expires=timestamp(a.expires_at);
  requireMatch(Number.isFinite(now)&&issued<=now&&now<expires&&expires>issued&&expires-issued<=30*86400000,'Approval expired, future-dated or exceeds 30 days');
  const entries=new Map();
  for(const e of a.entries){
    requireMatch(exact(e,['target','cve','package','version','severity','disposition','evidence','justification','controls'])&&
      str(e.target,512)&&typeof e.cve==='string'&&cve.test(e.cve)&&typeof e.package==='string'&&token.test(e.package)&&str(e.version,128)&&
      ['HIGH','CRITICAL'].includes(e.severity)&&['AFFECTED','NOT_AFFECTED_WITH_EVIDENCE'].includes(e.disposition)&&
      str(e.evidence)&&str(e.justification)&&Array.isArray(e.controls)&&e.controls.length>0&&e.controls.length<=16&&e.controls.every(x=>str(x,512)),
      'Invalid per-CVE approval entry');
    requireMatch(!entries.has(key(e)),'Duplicate approval entry');
    entries.set(key(e),e);
  }
  const seen=new Set();let accepted=0,blocked=0;
  for(const result of report.Results)for(const v of result.Vulnerabilities??[]){
    if(!['HIGH','CRITICAL'].includes(v.Severity))continue;
    const k=key({target:result.Target,cve:v.VulnerabilityID,package:v.PkgName,version:v.InstalledVersion,severity:v.Severity});
    // Only reviewed Debian OS CVEs, no fixable finding, no broad ignore or language dependency exemption.
    if(result.Class!=='os-pkgs'||result.Type!=='debian'||typeof v.FixedVersion!=='string'&&v.FixedVersion!==undefined&&v.FixedVersion!==null||
      (typeof v.FixedVersion==='string'&&v.FixedVersion.trim()!=='')||!entries.has(k)){
      blocked++;continue;
    }
    requireMatch(!seen.has(k),'Ambiguous duplicate scan finding');
    seen.add(k);accepted++;
  }
  requireMatch(seen.size===entries.size,'Unused approval entry or fix now reported');
  requireMatch(accepted+blocked===strict.blocked,'Incomplete finding accounting');
  return {blocked,accepted,strict,approval_sha256:approvalPin,expires_at:a.expires_at};
}
export async function readApproval(path,pin) {
  if(path==null){requireMatch(pin==null,'Missing approval file');return null;}
  return readFile(path);
}
