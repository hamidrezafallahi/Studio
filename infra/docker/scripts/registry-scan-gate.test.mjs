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
