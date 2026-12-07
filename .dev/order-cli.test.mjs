import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runOrderCli } from '../hosts/create-order/cli.ts';
import { order, orderCases, receipt } from './workerd/order-http-cases.mjs';

const cli = fileURLToPath(new URL('../hosts/create-order/cli.ts', import.meta.url));

test('standalone and recorded order CLI agree on stdout, stderr, and exit codes', async () => {
  const cases = [
    ...orderCases.filter(({ status }) => status !== 413).map(({ body, status, result, phase }) => ({
      args: [body], exitCode: { 201: 0, 409: 3, 400: 2 }[status],
      stdout: phase ? '' : JSON.stringify(result), stderr: phase ? result.error : '', phase,
    })),
    ...[[], ['{}', '{}']].map((args) => ({
      args, exitCode: 2, stdout: '', stderr: 'Pass one JSON order request.', phase: 'decode',
    })),
  ];

  for (const { args, exitCode, stdout, stderr, phase } of cases) {
    const standalone = spawnSync(process.execPath, [
      '--disable-warning=ExperimentalWarning', '--experimental-strip-types', cli, ...args,
    ], { encoding: 'utf8' });
    assert.equal(standalone.status, exitCode, standalone.stderr);
    assert.equal(standalone.stdout, stdout ? stdout + '\n' : '');
    assert.equal(standalone.stderr, stderr ? stderr + '\n' : '');

    const saved = [];
    const output = [];
    const errors = [];
    const status = await runOrderCli(args, {
      recording: {
        policy: { mode: 'metadata' },
        async save(record) { saved.push(record); },
      },
      stdout: (line) => output.push(line),
      stderr: (line) => errors.push(line),
    });
    assert.equal(status, exitCode);
    assert.equal(saved.length, 1);
    const [record] = saved;
    assert.deepEqual(errors, [`Invocation ${record.invocationId}`, ...(stderr ? [stderr] : [])]);
    assert.deepEqual(output, stdout ? [stdout] : []);
    assert.deepEqual(record.outcome.transport, { kind: 'cli', exitCode });
    assert.equal(record.outcome.phase, phase);
    assert.equal(Boolean(record.runId), phase !== 'decode');
  }
});

test('the standalone CLI runs through a symlinked directory', async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), 'owenflow-cli-symlink-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const linkedHost = join(scratch, 'host');
  await symlink(dirname(cli), linkedHost, 'junction');

  const command = spawnSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types',
    join(linkedHost, basename(cli)), JSON.stringify(order),
  ], { encoding: 'utf8' });
  assert.equal(command.status, 0, command.stderr);
  assert.equal(command.stderr, '');
  assert.equal(command.stdout, JSON.stringify(receipt) + '\n');
});

test('importing the CLI with an arbitrary process argument does not execute it', () => {
  const script = `import { runOrderCli } from ${JSON.stringify(new URL('../hosts/create-order/cli.ts', import.meta.url).href)};
    console.log(typeof runOrderCli);`;
  const command = spawnSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types',
    '--input-type=module', '--eval', script, 'not-a-cli-entrypoint',
  ], { encoding: 'utf8' });
  assert.equal(command.status, 0, command.stderr);
  assert.equal(command.stderr, '');
  assert.equal(command.stdout, 'function\n');
});
