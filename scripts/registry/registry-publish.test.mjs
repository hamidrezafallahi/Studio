import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../../infra/docker/scripts/registry-candidate.mjs';
import { validateAuthorization,verifyFreshReport,tagState } from './registry-publish.mjs';
const pin='a'.repeat(64),now=Date.parse('2026-12-12T12:00:00Z');
const a=()=>({format:1,request_sha256:pin,approved_by:'synthetic-owner',approved_at:'2026-12-12T11:00:00Z',expires_at:'2026-12-13T11:00:00Z',vendor_reviewed_at:'2026-12-12T10:00:00Z',scope:'PRIVATE_REGISTRY_ONLY_NO_DEPLOY',private_repository_confirmed:true,exclusive_writer_or_immutable_tags_confirmed:true,license_review_confirmed:true,isolated_runner_confirmed:true});
const check=v=>{const b=Buffer.from(JSON.stringify(v));return validateAuthorization(b,sha256(b),pin,now)};
test('separate exact publication authorization is required and short-lived',()=>{
 assert.equal(check(a()).request_sha256,pin);
 for(const patch of [{request_sha256:'b'.repeat(64)},{scope:'DEPLOY'},{private_repository_confirmed:false},{license_review_confirmed:false},{exclusive_writer_or_immutable_tags_confirmed:false},{isolated_runner_confirmed:false},{expires_at:'2026-12-14T11:00:00Z'},{expires_at:'2026-12-12T11:30:00Z'},{vendor_reviewed_at:'2026-12-11T09:00:00Z'},{approved_at:'2026-12-12T13:00:00Z'}])assert.throws(()=>check({...a(),...patch}));
 const b=Buffer.from(JSON.stringify(a()));assert.throws(()=>validateAuthorization(b,'b'.repeat(64),pin,now));
});
const id='sha256:'+'1'.repeat(64),candidate={image_id:id,role:'runtime'};
const v={PkgName:'lib-example',InstalledVersion:'1',VulnerabilityID:'CVE-2026-1234',Severity:'HIGH',FixedVersion:''};
const report=(findings=[v])=>({SchemaVersion:2,ArtifactType:'container_image',ArtifactName:'studio-runtime:registry-ci',Metadata:{ImageID:id,OS:{Family:'debian'}},Results:[{Class:'os-pkgs',Type:'debian',Target:'studio-runtime:registry-ci (debian 13.8)',Vulnerabilities:findings}]});
test('fresh scan must remain exactly within reviewed high/critical scope',()=>{
 assert.equal(verifyFreshReport(report(),report(),candidate),1);
 for(const f of [[],[v,{...v,VulnerabilityID:'CVE-2026-9999'}],[{...v,FixedVersion:'2'}],[{...v,Severity:'CRITICAL'}],[{...v,InstalledVersion:'2'}],[v,v]])assert.throws(()=>verifyFreshReport(report(),report(f),candidate));
 assert.throws(()=>verifyFreshReport(report(),{...report(),Metadata:{ImageID:'sha256:'+'2'.repeat(64),OS:{Family:'debian'}}},candidate));
});
test('tag collision detection rejects ambiguous listing and other destinations',()=>{
 const t='docker.io/sample-owner/studio:runtime-0.1.0-deadbeef';
 assert.equal(tagState({Tags:[]},t),false);
 assert.equal(tagState({Tags:['runtime-0.1.0-deadbeef']},t),true);
 assert.throws(()=>tagState({},t));assert.throws(()=>tagState({Tags:[]},'example.com/a/studio:latest'));
});
