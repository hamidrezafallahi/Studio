import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, manifestBinding } from './registry-candidate.mjs';
import { assessRisk } from './registry-risk.mjs';
const h='a'.repeat(64),i='sha256:'+h,m='sha256:'+'b'.repeat(64),pin='c'.repeat(64);
const now=Date.parse('2026-12-12T12:00:00Z');
const candidate={format:1,role:'runtime',platform:'linux/amd64',source_commit:'d'.repeat(40),pr_head:'e'.repeat(40),ci_run_id:'12',ci_attempt:'1',image_id:i,manifest_digest:m,archive_sha256:h,scan_sha256:h,sbom_sha256:h,evidence_sha256:h};
const finding={VulnerabilityID:'CVE-2026-1234',PkgName:'lib-example',InstalledVersion:'1:2.0-1',Severity:'HIGH',FixedVersion:''};
const report=(findings=[finding])=>({SchemaVersion:2,ArtifactType:'container_image',ArtifactName:'studio-runtime:registry-ci',Metadata:{ImageID:i,OS:{Family:'debian'}},Results:[{Class:'os-pkgs',Type:'debian',Target:'debian test',Vulnerabilities:findings}]});
const entry={target:'debian test',cve:finding.VulnerabilityID,package:finding.PkgName,version:finding.InstalledVersion,severity:'HIGH',disposition:'AFFECTED',evidence:'synthetic only',justification:'synthetic only',controls:['synthetic only']};
const approval=()=>({format:1,candidate_sha256:pin,manifest_digest:m,approved_by:'synthetic-owner',approved_at:'2026-12-12T00:00:00Z',expires_at:'2027-01-11T00:00:00Z',entries:[{...entry}]});
const check=(a,r=report(),p=pin)=>{const bytes=Buffer.from(JSON.stringify(a));return assessRisk({candidate,report:r,pin:p},bytes,sha256(bytes),now)};
test('no approval preserves strict gate; exact synthetic approval accounts for one finding',()=>{
 assert.equal(assessRisk({candidate,report:report(),pin},null,null,now).blocked,1);
 const result=check(approval());assert.equal(result.blocked,0);assert.equal(result.accepted,1);
 assert.equal(result.strict.blocked,1);
});
test('wrong digest, descriptor pin, version, expiry, disposition or duplicate fails closed',()=>{
 for(const a of [{...approval(),manifest_digest:i},{...approval(),candidate_sha256:h},{...approval(),expires_at:'2027-01-12T00:00:00Z'},{...approval(),expires_at:'2026-12-12T01:00:00Z'},{...approval(),entries:[{...entry,version:'other'}]},{...approval(),entries:[{...entry,disposition:'UNDER_INVESTIGATION'}]},{...approval(),entries:[entry,entry]}])assert.throws(()=>check(a));
 const bytes=Buffer.from(JSON.stringify(approval()));assert.throws(()=>assessRisk({candidate,report:report(),pin},bytes,h,now));
});
test('new finding blocks, fixable or unmatched approval cannot be used',()=>{
 assert.equal(check(approval(),report([finding,{...finding,VulnerabilityID:'CVE-2026-5678'}])).blocked,1);
 assert.throws(()=>check(approval(),report([{...finding,FixedVersion:'2.0-2'}])));
 assert.throws(()=>check(approval(),report([])));
 assert.throws(()=>check(approval(),report([finding,finding])));
});
test('OCI digest is raw manifest hash, not image config ID; reject wrong manifest ID and index',()=>{
 const manifest={schemaVersion:2,mediaType:'application/vnd.oci.image.manifest.v1+json',config:{mediaType:'application/vnd.oci.image.config.v1+json',digest:i,size:10},layers:[{mediaType:'application/vnd.oci.image.layer.v1.tar+gzip',digest:m,size:100}]};
 const bytes=Buffer.from(JSON.stringify(manifest));const id='sha256:'+sha256(bytes);assert.equal(manifestBinding(bytes,id),id);
 assert.throws(()=>manifestBinding(bytes,m));assert.throws(()=>manifestBinding(bytes,i));assert.throws(()=>manifestBinding(Buffer.from(JSON.stringify({...manifest,mediaType:'application/vnd.oci.image.index.v1+json'})),i));
});

test('approval cannot use array coercion for package or CVE',()=>{
 for(const patch of [{package:[entry.package]},{cve:[entry.cve]}])assert.throws(()=>check({...approval(),entries:[{...entry,...patch}]}));
});
