// Verify the actual rendered Compose topology before creating resources.
// No output includes resolved configuration or secret contents.
import assert from 'node:assert/strict';
const project = process.argv[2];
assert.match(project, /^studio-t05-[0-9a-f]{16}$/);
let data = '';
for await (const chunk of process.stdin) data += chunk;
const config = JSON.parse(data);
assert.equal(config.name, project);
const topology = {
  postgres: ['db'], bootstrap: ['db'], migrate: ['db'], api: ['app','db'],
  'luca-build': [], 'luca-postgres': ['luca-db'], 'luca-migrate': ['luca-db'],
  'luca-provision': ['luca-db'], 'luca-api': ['luca-db','mcp'], probe: ['app','mcp'],
};
assert.deepEqual(Object.keys(config.services).sort(), Object.keys(topology).sort());
for (const [name, service] of Object.entries(config.services)) {
  assert.deepEqual(Object.keys(service.networks ?? {}).sort(), topology[name]);
  assert.ok(!service.ports?.length && !service.privileged);
  assert.ok(!service.network_mode || (name === 'luca-build' && service.network_mode === 'none'));
  for (const mount of service.volumes ?? []) {
    if (mount.type === 'bind') {
      assert.equal(mount.read_only, true);
      assert.ok(['/opt/t05/luca-entry.sh','/docker-entrypoint-initdb.d/10-t05.sh'].includes(mount.target));
    } else assert.equal(mount.type, 'volume');
  }
}
assert.deepEqual(Object.keys(config.networks).sort(), ['app','db','luca-db','mcp']);
for (const network of Object.values(config.networks)) {
  assert.equal(network.internal, true);
  assert.ok(!network.external && network.name.startsWith(project + '_'));
}
for (const volume of Object.values(config.volumes)) assert.ok(!volume.external && volume.name.startsWith(project + '_'));
assert.equal(config.services['luca-api'].environment.ContentIntegration__PublishEnabled, 'false');
assert.equal(config.services['luca-api'].environment.ContentIntegration__DelegatedApprovalEnabled, 'false');
for (const [name, service] of Object.entries(config.services)) {
  const credentialMounts = (service.secrets ?? []).map(s => s.source).filter(s => ['luca_reader','luca_reader_rotated'].includes(s)).sort();
  assert.deepEqual(credentialMounts, ['luca-provision','probe'].includes(name) ? ['luca_reader','luca_reader_rotated'] : []);
}
assert.deepEqual(config.services.probe.secrets.map(s => s.source).sort(), ['luca_ca','luca_reader','luca_reader_rotated']);
console.log('T05 Compose topology PASS: four internal networks, isolated project volumes, no ports, no worker, publication disabled');
