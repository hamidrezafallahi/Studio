import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from './registry-scan-gate.mjs';
const report=severity=>({SchemaVersion:2,Results:[{Target:'synthetic',Vulnerabilities:[{VulnerabilityID:'SYNTHETIC',Severity:severity}]}]});
test('vulnerability gate includes unfixed high and critical issues',()=>{
  for(const s of ['HIGH','CRITICAL'])assert.equal(evaluate(report(s)).blocked,1);
  assert.equal(evaluate(report('MEDIUM')).blocked,0);
});
test('malformed or absent scan data fails closed',()=>{
  for(const r of [{},{SchemaVersion:2,Results:[]},report('other')])assert.throws(()=>evaluate(r));
});

test('scan gate rejects mismatched image identity or absent OS inventory',()=>{
  const id='sha256:'+'a'.repeat(64),tag='studio-runtime:registry-ci';
  const v={...report('LOW'),ArtifactType:'container_image',ArtifactName:tag,Metadata:{ImageID:id,OS:{Family:'debian'}},
    Results:[{Class:'os-pkgs',Target:'synthetic OS',Vulnerabilities:[]}]};
  assert.equal(evaluate(v,id,tag).blocked,0);
  assert.throws(()=>evaluate(v,'sha256:'+'b'.repeat(64),tag),/expected image/);
  assert.throws(()=>evaluate({...v,Results:[{Class:'lang-pkgs',Target:'synthetic language'}]},id,tag),/OS package/);
});

test('triage counts fixed and unfixed occurrences without relaxing the gate',()=>{
  const v={SchemaVersion:2,Results:[{Target:'synthetic',Vulnerabilities:[
    {VulnerabilityID:'A',PkgName:'lib-a',Severity:'HIGH',FixedVersion:'2'},
    {VulnerabilityID:'A',PkgName:'lib-b',Severity:'CRITICAL',FixedVersion:''},
    {VulnerabilityID:'B',PkgName:'lib-a',Severity:'HIGH'},
    {VulnerabilityID:'C',PkgName:'other',Severity:'LOW',FixedVersion:'2'}]}]};
  const a=evaluate(v);
  assert.equal(a.blocked,3);assert.equal(a.high,2);assert.equal(a.critical,1);
  assert.equal(a.fixable,1);assert.equal(a.without_reported_fix,2);assert.equal(a.unique_advisories,2);
  assert.deepEqual(a.packages,[{package:'lib-a',blocked:2,fixable:1},{package:'lib-b',blocked:1,fixable:0}]);
});
