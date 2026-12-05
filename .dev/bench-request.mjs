import assert from 'node:assert/strict';
import { cpus, release } from 'node:os';
import { Hono } from 'hono';
import { normalize } from '../examples/normalize-message/steps/normalize-message/run.ts';
import { normalizeMessage } from '../examples/normalize-message/normalize-message.ts';

function route(transform) {
  const app = new Hono();
  app.post('/normalize', async (context) => {
    const input = await context.req.json();
    return context.json(await transform(input, context.req.raw.signal));
  });
  return app;
}

const direct = route(async (request, signal) => (await normalize({ inputs: { request }, signal })).result);
const workflow = route(normalizeMessage);
const cases = [
  { message: '  Hello    Owenflow  ', expected: { message: 'Hello Owenflow', words: 2 } },
  { message: 'Three\twords\u00a0here.', expected: { message: 'Three words here.', words: 3 } },
  { message: '🌊', expected: { message: '🌊', words: 1 } },
].map(({ message, expected }) => ({ body: JSON.stringify({ message }), expected }));

async function measure(app, index) {
  const { body, expected } = cases[index % cases.length];
  const start = performance.now();
  const response = await app.request('/normalize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  const output = await response.json();
  const elapsedUs = (performance.now() - start) * 1000;
  assert.equal(response.status, 200);
  assert.deepEqual(output, expected);
  return elapsedUs;
}

function summarize(samples) {
  const ordered = samples.toSorted((a, b) => a - b);
  const percentile = (fraction) => Number(ordered[Math.ceil(fraction * ordered.length) - 1].toFixed(1));
  return { p50: percentile(0.5), p95: percentile(0.95) };
}

async function sample(round, count) {
  const directTimes = [];
  const workflowTimes = [];
  for (let index = 0; index < count; index++) {
    if ((index + round) % 2 === 0) {
      directTimes.push(await measure(direct, index));
      workflowTimes.push(await measure(workflow, index));
    } else {
      workflowTimes.push(await measure(workflow, index));
      directTimes.push(await measure(direct, index));
    }
  }
  return { directHono: summarize(directTimes), owenflowHono: summarize(workflowTimes) };
}

const requestsPerPath = 1500;
console.log(JSON.stringify({
  node: process.version,
  platform: `${process.platform} ${release()} ${process.arch}`,
  cpu: cpus()[0]?.model,
  units: 'microseconds',
  requestsPerPath,
}));
await sample(0, 1000);
for (let round = 1; round <= 4; round++) {
  console.log(JSON.stringify({ round, ...await sample(round, requestsPerPath) }));
}
