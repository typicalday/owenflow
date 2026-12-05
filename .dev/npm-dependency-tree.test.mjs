import assert from 'node:assert/strict';
import { test } from 'node:test';
import { npmInstanceFingerprint, traceNpmDependency } from '../tools/npm-dependency-tree.mjs';

const pkg = (version, fields = {}) => ({ version, integrity: `sha512-${version}`, ...fields });
const lock = (packages, lockfileVersion = 3) => ({ lockfileVersion, packages: { '': {}, ...packages } });
const importer = { specifier: '@vendor/task/format', from: 'examples/shop/steps/task.ts' };

function changes(before, after) {
  const identities = (snapshot) => new Map(traceNpmDependency(snapshot, importer).instances
    .map((instance) => [instance.path, npmInstanceFingerprint(instance)]));
  const prior = identities(before);
  const next = identities(after);
  return [...new Set([...prior.keys(), ...next.keys()])].sort().filter((path) => prior.get(path) !== next.get(path));
}

test('a scoped subpath uses the nearest locked instance and its own dependency tree', () => {
  const packages = {
    'node_modules/@vendor/task': pkg('1.0.0'),
    'examples/shop/node_modules/@vendor/task': pkg('2.0.0', { dependencies: { format: '^2.0.0' } }),
    'examples/shop/node_modules/@vendor/task/node_modules/format': pkg('2.0.0'),
    'node_modules/format': pkg('1.0.0'),
  };
  const before = lock(packages, 2);
  const after = lock({ ...packages, 'node_modules/format': pkg('1.1.0') });
  assert.deepEqual(changes(before, after), []);
  assert.deepEqual(traceNpmDependency(after, importer).instances.map(({ path }) => path), [
    'examples/shop/node_modules/@vendor/task', 'examples/shop/node_modules/@vendor/task/node_modules/format',
  ]);

  const changed = changes(before, lock({
    ...packages, 'examples/shop/node_modules/@vendor/task/node_modules/format': pkg('2.1.0'),
  }));
  assert.deepEqual(changed, ['examples/shop/node_modules/@vendor/task/node_modules/format']);
});

test('hoisted and peer dependencies preserve transitive integrity changes and terminate cycles', () => {
  const packages = {
    'node_modules/@vendor/task': pkg('1.0.0', { peerDependencies: { framework: '^1.0.0' } }),
    'node_modules/framework': pkg('1.0.0', { dependencies: { '@vendor/task': '^1.0.0', helper: '^1.0.0' } }),
    'node_modules/helper': pkg('1.0.0'),
  };
  const after = lock({
    ...packages, 'node_modules/helper': pkg('1.0.0', { integrity: 'sha512-republished' }),
  });
  const trace = traceNpmDependency(after, importer);
  assert.equal(trace.instances.length, 3);
  assert.deepEqual(trace.instances.find(({ name }) => name === 'helper').chain, ['@vendor/task', 'framework', 'helper']);
  assert.deepEqual(changes(lock(packages), after), ['node_modules/helper']);
});

test('a dependency chain records the exact intermediate installations', () => {
  const inner = 'node_modules/right/node_modules/formatter';
  const packages = {
    'node_modules/@vendor/task': pkg('1.0.0', { dependencies: { left: '*', right: '*' } }),
    'node_modules/left': pkg('1.0.0', { dependencies: { formatter: '1.0.0' } }),
    'node_modules/right': pkg('1.0.0', { dependencies: { formatter: '2.0.0' } }),
    'node_modules/formatter': pkg('1.0.0'),
    [inner]: pkg('2.0.0', { dependencies: { leaf: '*' } }),
    'node_modules/leaf': pkg('1.0.0'),
  };
  const trace = traceNpmDependency(lock(packages), importer);
  const leaf = trace.instances.find(({ name }) => name === 'leaf');
  assert.deepEqual(leaf.chain, ['@vendor/task', 'right', 'formatter', 'leaf']);
  assert.deepEqual(leaf.chainPaths, [
    'node_modules/@vendor/task', 'node_modules/right', inner, 'node_modules/leaf',
  ]);
});

test('optional paths include possible fallback installs and detect newly available optional peers', () => {
  const nearest = 'node_modules/@vendor/task/node_modules/native';
  const packages = {
    'node_modules/@vendor/task': pkg('1.0.0', {
      dependencies: { missing: '^1.0.0' },
      optionalDependencies: { missing: '^2.0.0', native: '^1.0.0' },
      peerDependencies: { plugin: '^1.0.0' },
      peerDependenciesMeta: { plugin: { optional: true } },
    }),
    [nearest]: pkg('1.0.0', { optional: true, os: ['linux'] }),
    'node_modules/native': pkg('1.0.0'),
  };
  const before = lock(packages);
  const after = lock({
    ...packages, 'node_modules/native': pkg('1.1.0'), 'node_modules/plugin': pkg('1.1.0', { optional: true }),
  });
  const trace = traceNpmDependency(before, importer);
  assert.deepEqual(trace.instances[0].edges.find(({ name }) => name === 'native').candidates,
    [nearest, 'node_modules/native']);
  assert.deepEqual(changes(before, after), [
    'node_modules/@vendor/task', 'node_modules/native', 'node_modules/plugin',
  ]);
});

test('missing required edges and unsupported lock content produce an explicit unknown', () => {
  const primary = 'node_modules/@vendor/task';
  for (const [snapshot, reason] of [
    [lock({}, 1), /npm package-lock v2 or v3/u],
    [lock({}), /No locked install/u],
    [lock({ [primary]: { link: true, resolved: 'packages/task' } }), /Linked install/u],
    [lock({ [primary]: pkg('1.0.0', { name: 12 }) }), /Invalid package name/u],
    [lock({ [primary]: pkg('1.0.0', { resolved: 'file:vendor.tgz' }) }), /Unsupported package source/u],
    [lock({ [primary]: { version: '1.0.0' } }), /Missing version or integrity/u],
    [lock({ [primary]: pkg('1.0.0', { dependencies: { missing: '^1.0.0' } }) }), /Missing dependency/u],
    [lock({
      [primary]: pkg('1.0.0', { peerDependencies: { peer: '^1.0.0' } }),
      [`${primary}/node_modules/peer`]: pkg('1.0.0'),
    }), /Peer peer is installed inside/u],
  ]) {
    const result = traceNpmDependency(snapshot, importer);
    assert.equal(result.status, 'unknown');
    assert.match(result.reason, reason);
  }
});

test('malformed subpaths cannot resolve as ordinary package imports', () => {
  const snapshot = lock({ 'node_modules/pkg': pkg('1.0.0') });
  for (const specifier of ['pkg/../x', 'pkg/./x', 'pkg//x', 'pkg/node_modules/x', 'pkg/%2E%2E/x', '@./x']) {
    const result = traceNpmDependency(snapshot, { ...importer, specifier });
    assert.equal(result.status, 'unknown');
    assert.match(result.reason, /Expected a bare package import/u);
  }
});
