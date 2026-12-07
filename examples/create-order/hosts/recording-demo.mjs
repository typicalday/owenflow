import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileRecordingSink } from '@typicalday/owenflow-inspect/filesystem';
import { capturePolicy } from './capture-profiles.mjs';
import { runOrderCli } from './cli.ts';
import { createOrderApp, invocationHeader } from './http.ts';

const sample = {
  orderId: 'sample-order',
  sku: 'sample-notebook',
  quantity: 2,
  destination: 'metro',
  service: 'standard',
  maxTotalCents: 1100,
};

async function seed(options, directory) {
  const app = createOrderApp({ recording: options });
  const cases = [
    JSON.stringify(sample),
    JSON.stringify({ ...sample, service: 'express' }),
    JSON.stringify({ ...sample, service: 'overnight' }),
    '{',
  ];
  for (const body of cases) {
    const response = await app.request('/orders', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body,
    });
    const id = response.headers.get(invocationHeader);
    console.log(`HTTP ${response.status} ${id}`);
  }
  await runOrderCli([JSON.stringify(sample)], { recording: options, stdout() {}, stderr: console.log });
  console.log(`Recordings: ${directory}`);
}

async function serve(options, directory, port) {
  const app = createOrderApp({ recording: options });
  const server = createServer(async (incoming, outgoing) => {
    const controller = new AbortController();
    outgoing.on('close', () => {
      if (!outgoing.writableFinished) controller.abort();
    });
    try {
      const url = new URL(`http://127.0.0.1${incoming.url}`);
      const includeBody = incoming.method !== 'GET' && incoming.method !== 'HEAD';
      const request = new Request(url, {
        method: incoming.method,
        headers: incoming.headers,
        signal: controller.signal,
        ...(includeBody && { body: Readable.toWeb(incoming), duplex: 'half' }),
      });
      const response = await app.fetch(request);
      const body = Buffer.from(await response.arrayBuffer());
      if (response.status === 413) outgoing.setHeader('connection', 'close');
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(body);
    } catch {
      if (outgoing.destroyed) return;
      if (outgoing.headersSent) {
        outgoing.destroy();
        return;
      }
      outgoing.writeHead(500, { 'content-type': 'application/json' });
      outgoing.end('{"error":"Could not complete order request."}');
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  console.log(`POST http://127.0.0.1:${server.address().port}/orders`);
  console.log(`Recordings: ${directory}`);
}

async function main([command, ...args]) {
  if (!command || command === '--help') {
    console.log('Usage: npm run --silent inspect:order -- <seed | serve | cli JSON>');
    console.log('Environment: OWENFLOW_RECORD_DIR, OWENFLOW_CAPTURE (metadata, selected, local-debug), OWENFLOW_ORDER_PORT.');
    return 0;
  }
  if (!['seed', 'serve', 'cli'].includes(command)) {
    console.error('Expected seed, serve, or cli.');
    return 2;
  }
  const directory = resolve(process.env.OWENFLOW_RECORD_DIR ?? join(tmpdir(), `owenflow-inspect-order-${process.getuid?.() ?? 'user'}`));
  const policy = capturePolicy(process.env.OWENFLOW_CAPTURE);
  const sink = fileRecordingSink(directory);
  let saveFailed = false;
  const options = {
    policy,
    async save(recording) {
      try {
        await sink.write(recording);
      } catch {
        saveFailed = true;
        console.error(`Could not save recording ${recording.invocationId}.`);
      }
    },
  };

  switch (command) {
    case 'seed':
      await seed(options, directory);
      return saveFailed ? 1 : 0;
    case 'serve': {
      const port = Number(process.env.OWENFLOW_ORDER_PORT ?? 4317);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error('OWENFLOW_ORDER_PORT must be an integer from 0 to 65535.');
        return 2;
      }
      await serve(options, directory, port);
      return 0;
    }
    case 'cli':
      return runOrderCli(args, { recording: options });
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (error?.message?.startsWith('OWENFLOW_CAPTURE')) {
    console.error(error.message);
  } else if (error?.syscall === 'listen' && error.code) {
    console.error(`Could not listen on 127.0.0.1 (${error.code}).`);
  } else {
    console.error('Could not run the local order demo.');
  }
  process.exitCode = 1;
}
