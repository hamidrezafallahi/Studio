// Gate vulnerability JSON from the exact locally tested image. Secret scan
// runs separately; its raw report is never uploaded.
import { readFile } from 'node:fs/promises';
export function evaluate(report){
  if(!report||report.SchemaVersion!==2||!Array.isArray(report.Results)||!report.Results.length)throw new Error('Missing vulnerability scan results');
  let blocked=0,total=0;
  for(const result of report.Results){
    if(!result||typeof result.Target!=='string'||(result.Vulnerabilities!=null&&!Array.isArray(result.Vulnerabilities)))throw new Error('Malformed vulnerability results');
    for(const v of result.Vulnerabilities??[]){
      if(!v||typeof v.VulnerabilityID!=='string'||!['UNKNOWN','LOW','MEDIUM','HIGH','CRITICAL'].includes(v.Severity))throw new Error('Malformed vulnerability entry');
      total++;if(['HIGH','CRITICAL'].includes(v.Severity))blocked++;
    }
  }
  return {total,blocked};
}
if(process.argv[1]&&process.argv[1].endsWith('/registry-scan-gate.mjs')){
  try{const result=evaluate(JSON.parse(await readFile(process.argv[2],'utf8')));console.log(JSON.stringify(result));if(result.blocked)process.exitCode=1;}
  catch(e){console.error(e.message);process.exitCode=1;}
}
