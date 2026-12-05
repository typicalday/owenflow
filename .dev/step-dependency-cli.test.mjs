import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const example = new URL('../examples/normalize-message/', import.meta.url);
const cli = fileURLToPath(new URL('../tools/check.mjs', import.meta.url));
const handler = 'steps/normalize-message/run.ts';
const helper = 'steps/normalize-message/text.ts';

function checkout(t, { externalImport = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'owenflow-dependency-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(example, root, { recursive: true });
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Fixture Owner', '-c', 'user.email=owner@example.test', '-c', 'commit.gpgSign=false', ...args,
  ], { cwd: root, encoding: 'utf8' }).trim();
  const write = (path, source) => writeFileSync(join(root, path), source);
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const dependencies = { formatter: '1.0.0', tokenizer: '9.0.0' };
  const locked = (name, version) => ({
    version,
    integrity: `sha512-${createHash('sha512').update(`${name}@${version}`).digest('base64')}`,
  });
  const writeLockfile = (version) => write('package-lock.json', JSON.stringify({
    name: 'dependency-cli-fixture',
    lockfileVersion: 3,
    packages: {
      '': { name: 'dependency-cli-fixture', dependencies },
      'node_modules/formatter': { ...locked('formatter', '1.0.0'), dependencies: { tokenizer: '^1.0.0' } },
      'node_modules/formatter/node_modules/tokenizer': locked('tokenizer', version),
      'node_modules/tokenizer': locked('tokenizer', '9.0.0'),
    },
  }));

  write('package.json', JSON.stringify({ name: 'dependency-cli-fixture', private: true, type: 'module', dependencies }));
  if (externalImport) {
    const inventory = JSON.parse(read('.owenflow-policy.json'));
    inventory.isolation.steps[0].private = [helper];
    write('.owenflow-policy.json', JSON.stringify(inventory));
    write(handler, `import { format } from './text.ts';\n${read(handler).replace("words.join(' ')", "format(words.join(' '))")}`);
    write(helper, "import { formatText } from 'formatter';\nexport const format = (text: string) => formatText(text);\n");
  }
  writeLockfile('1.0.0');
  git('init', '--quiet', '--initial-branch=main');
  git('add', '.');
  git('commit', '--quiet', '-m', 'Approve dependency baseline');
  const base = git('rev-parse', 'HEAD');
  const check = (...args) => spawnSync(process.execPath, [cli, '--plan', '--base', base, ...args], {
    cwd: root, encoding: 'utf8',
  });
  return { check, write, writeLockfile };
}

test('lockfile changes report the nested dependency reached through step-private code even when lint rejects the import', (t) => {
  const { check, writeLockfile } = checkout(t, { externalImport: true });
  writeLockfile('1.1.0');

  const chain = `${handler} -> ${helper} -> formatter@1.0.0`;
  const nestedPath = 'node_modules/formatter/node_modules/tokenizer';
  for (const args of [[], ['--full']]) {
    const { status, stdout, stderr } = check(...args);
    assert.equal(status, 1, `${stdout}\n${stderr}`);
    assert.match(stdout, /Step dependency report \(advisory\)/u);
    assert.ok(stdout.includes(`Affected step ${handler}`), stdout);
    assert.ok(stdout.includes(`Before: ${chain} -> tokenizer@1.0.0 (${nestedPath})`), stdout);
    assert.ok(stdout.includes(`After: ${chain} -> tokenizer@1.1.0 (${nestedPath})`), stdout);
    assert.doesNotMatch(stdout, /tokenizer@9\.0\.0/u);
    assert.match(stdout, /Lockfile changes require full verification/u);
    assert.match(stderr, /Import only approved modules for private: formatter/u);
  }
});

test('a lockfile change still selects all suites for a policy-compliant application', (t) => {
  const { check, writeLockfile } = checkout(t);
  writeLockfile('1.1.0');

  for (const args of [[], ['--full']]) {
    const { status, stdout, stderr } = check(...args);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /Owenflow application isolation passed/u);
    assert.match(stdout, /Verification mode: full/u);
    assert.match(stdout, /^Run normalize-message\.test\.ts — full verification$/mu);
    assert.match(stdout, /^Run steps\/normalize-message\/run\.test\.ts — full verification$/mu);
    assert.doesNotMatch(stdout, /^Defer /mu);
  }
});

test('a malformed candidate lockfile reports incomplete coverage while selecting all suites', (t) => {
  const { check, write } = checkout(t);
  write('package-lock.json', '{');
  const { status, stdout, stderr } = check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /Step dependency report \(advisory\)/u);
  assert.match(stdout, /^Coverage: Current: package-lock\.json: (?:Invalid JSON|Malformed)/imu);
  assert.match(stdout, /Verification mode: full/u);
});
