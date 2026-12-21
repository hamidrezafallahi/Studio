// Gate vulnerability JSON from the exact locally tested image. Secret scan
// runs separately; its raw report is never uploaded.
import { readFile } from 'node:fs/promises';
export function evaluate(report,expectedId,expectedTag){
  if(!report||report.SchemaVersion!==2||!Array.isArray(report.Results)||!report.Results.length)throw new Error('Missing vulnerability scan results');
  if(expectedId!==undefined||expectedTag!==undefined){
    if(typeof expectedId!=='string'||!/^sha256:[a-f0-9]{64}$/.test(expectedId)||typeof expectedTag!=='string'||report.ArtifactType!=='container_image'||report.ArtifactName!==expectedTag||report.Metadata?.ImageID!==expectedId||!report.Metadata?.OS?.Family||!report.Results.some(r=>r.Class==='os-pkgs'))
      throw new Error('Scan is not bound to the expected image and OS package inventory');
  }
  let blocked=0,total=0,fixable=0,critical=0;
  const packages=new Map(),unique=new Set();
  for(const result of report.Results){
    if(!result||typeof result.Target!=='string'||(result.Vulnerabilities!=null&&!Array.isArray(result.Vulnerabilities)))throw new Error('Malformed vulnerability results');
    for(const v of result.Vulnerabilities??[]){
      if(!v||typeof v.VulnerabilityID!=='string'||!['UNKNOWN','LOW','MEDIUM','HIGH','CRITICAL'].includes(v.Severity))throw new Error('Malformed vulnerability entry');
      total++;
      if(['HIGH','CRITICAL'].includes(v.Severity)){
        blocked++;if(v.Severity==='CRITICAL')critical++;
        const fixed=typeof v.FixedVersion==='string'&&v.FixedVersion.trim().length>0;
        if(fixed)fixable++;
        unique.add(v.VulnerabilityID);
        const name=typeof v.PkgName==='string'?v.PkgName:'unknown';
        const row=packages.get(name)??{package:name,blocked:0,fixable:0};
        row.blocked++;if(fixed)row.fixable++;packages.set(name,row);
      }
    }
  }
  return {total,blocked,critical,high:blocked-critical,fixable,without_reported_fix:blocked-fixable,unique_advisories:unique.size,packages:[...packages.values()].sort((a,b)=>b.blocked-a.blocked||a.package.localeCompare(b.package))};
}
if(process.argv[1]&&process.argv[1].endsWith('/registry-scan-gate.mjs')){
  try{const result=evaluate(JSON.parse(await readFile(process.argv[2],'utf8')),process.argv[3]??null,process.argv[4]??null);console.log(JSON.stringify(result));if(result.blocked)process.exitCode=1;}
  catch(e){console.error(e.message);process.exitCode=1;}
}
