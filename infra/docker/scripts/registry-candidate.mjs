// Bind the retained single-platform OCI manifest to the Docker manifest ID tested
// by the existing strict scanner. Does not grant approval or publish anything.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from './registry-scan-gate.mjs';
export const hex = /^[0-9a-f]{64}$/;
export const digest = /^sha256:[0-9a-f]{64}$/;
export const commit = /^[0-9a-f]{40}$/;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export async function fileHash(path) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
export function exact(v, keys) {
  return v!==null && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
}
export function requireMatch(ok, message) { if (!ok) throw Error(message); }
export function manifestBinding(bytes, imageID) {
  const m=JSON.parse(bytes.toString('utf8'));
  requireMatch(digest.test(imageID) && m.schemaVersion===2 &&
    m.mediaType==='application/vnd.oci.image.manifest.v1+json' &&
    m.config?.mediaType==='application/vnd.oci.image.config.v1+json' &&
    digest.test(m.config.digest) && Number.isSafeInteger(m.config.size) && m.config.size>0 &&
    Array.isArray(m.layers) && m.layers.length>0 &&
    m.layers.every(l=>digest.test(l.digest)&&Number.isSafeInteger(l.size)&&l.size>0 &&
      ['application/vnd.oci.image.layer.v1.tar','application/vnd.oci.image.layer.v1.tar+gzip','application/vnd.oci.image.layer.v1.tar+zstd'].includes(l.mediaType)),
    'Invalid OCI manifest/config or unsupported image format');
  const manifest='sha256:'+sha256(bytes);
  requireMatch(manifest===imageID,'OCI manifest digest does not match tested Docker image ID');
  return manifest;
}
export function validateCandidate(v) {
  requireMatch(exact(v,['format','role','platform','source_commit','pr_head','ci_run_id','ci_attempt','image_id','manifest_digest','archive_sha256','scan_sha256','sbom_sha256','evidence_sha256']) &&
    v.format===1 && ['runtime','dashboard'].includes(v.role) && v.platform==='linux/amd64' &&
    commit.test(v.source_commit) && commit.test(v.pr_head) &&
    typeof v.ci_run_id==='string' && /^[1-9][0-9]{0,19}$/.test(v.ci_run_id) &&
    typeof v.ci_attempt==='string' && /^[1-9][0-9]{0,9}$/.test(v.ci_attempt) &&
    digest.test(v.image_id) && digest.test(v.manifest_digest) &&
    [v.archive_sha256,v.scan_sha256,v.sbom_sha256,v.evidence_sha256].every(x=>typeof x==='string'&&hex.test(x)),
    'Invalid candidate descriptor');
  return v;
}
const common=['source.txt','image.txt','node-final.sha256','dependency-inventory.tsv','scanner-version-after.txt','oci-index.json','archive-before.sha256'];
export async function evidenceHash(dir,role) {
  const files=role==='runtime'?[...common,'media-linkage.txt','binary-symbols.txt','binary-files.txt']:common;
  const lines=[];
  for(const name of files.sort()) lines.push(name+' '+await fileHash(join(dir,name)));
  return sha256(lines.join('\n')+'\n');
}
export async function recordCandidate(dir,role,run,attempt) {
  const source=Object.fromEntries((await readFile(join(dir,'source.txt'),'utf8')).trim().split('\n').map(l=>l.split('=')));
  const [id,platform,user]=(await readFile(join(dir,'image.txt'),'utf8')).trim().split(/\s+/);
  requireMatch(platform==='linux/amd64' && user==='node','Unexpected image platform/user');
  const raw=await readFile(join(dir,'manifest.json'));
  const scan=await readFile(join(dir,'vulnerabilities.json'));
  evaluate(JSON.parse(scan),id,'studio-'+role+':registry-ci');
  const result=validateCandidate({format:1,role,platform,source_commit:source.checkout,pr_head:source.pr_head,
    ci_run_id:run,ci_attempt:attempt,image_id:id,manifest_digest:manifestBinding(raw,id),
    archive_sha256:await fileHash(join(dir,'candidate.oci.tar')),scan_sha256:sha256(scan),
    sbom_sha256:await fileHash(join(dir,'sbom.cdx.json')),evidence_sha256:await evidenceHash(dir,role)});
  await writeFile(join(dir,'candidate.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  return result;
}
// The descriptor SHA must come from an independently trusted owner/CI record.
export async function verifyCandidate(dir,pin) {
  const bytes=await readFile(join(dir,'candidate.json'));
  requireMatch(typeof pin==='string'&&hex.test(pin)&&sha256(bytes)===pin,'Candidate descriptor pin mismatch');
  const v=validateCandidate(JSON.parse(bytes));
  const raw=await readFile(join(dir,'manifest.json'));
  const scan=await readFile(join(dir,'vulnerabilities.json'));
  requireMatch(manifestBinding(raw,v.image_id)===v.manifest_digest &&
    sha256(scan)===v.scan_sha256 &&
    await fileHash(join(dir,'candidate.oci.tar'))===v.archive_sha256 &&
    await fileHash(join(dir,'sbom.cdx.json'))===v.sbom_sha256 &&
    await evidenceHash(dir,v.role)===v.evidence_sha256,'Candidate evidence/archive mismatch');
  const report=JSON.parse(scan);
  evaluate(report,v.image_id,'studio-'+v.role+':registry-ci');
  return {candidate:v,report,pin};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const [dir,role,run,attempt,...rest]=process.argv.slice(2);
    requireMatch(dir&&role&&run&&attempt&&!rest.length,'Usage: registry-candidate.mjs DIR ROLE RUN ATTEMPT');
    console.log(JSON.stringify(await recordCandidate(dir,role,run,attempt)));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
