/**
 * autoPort 端到端：真实 server + 真实端口冲突，验证代理能自动换端口继续服务。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';

import { buildConfig } from '../src/config.js';
import { Logger } from '../src/logger.js';
import { createProxyServer } from '../src/proxy.js';

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startUpstream() {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"choices":[{"message":{"content":"ok"}}]}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('autoPort 打开时，被占用的端口自动 +1 且代理仍可服务', async (t) => {
  const upstream = await startUpstream();
  const busyPort = await freePort();
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(busyPort, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => blocker.close(resolve)));
  t.after(() => upstream.close());

  const config = buildConfig({
    flags: {
      listen: { host: '127.0.0.1', port: busyPort, autoPort: true },
      upstream: { host: '127.0.0.1', port: upstream.port, protocol: 'http' },
      log: { level: 'silent' },
    },
  });
  const proxy = createProxyServer({ config, logger: new Logger({ level: 'silent', toConsole: false }) });
  t.after(() => proxy.close());

  const address = await proxy.listen();
  assert.equal(address.port, busyPort + 1, '应当落到下一个端口');

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'test', messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.equal(response.status, 200);
});

test('autoPort 关闭时，被占用的端口原样报错', async (t) => {
  const upstream = await startUpstream();
  const busyPort = await freePort();
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(busyPort, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => blocker.close(resolve)));
  t.after(() => upstream.close());

  const config = buildConfig({
    flags: {
      listen: { host: '127.0.0.1', port: busyPort, autoPort: false },
      upstream: { host: '127.0.0.1', port: upstream.port, protocol: 'http' },
      log: { level: 'silent' },
    },
  });
  const proxy = createProxyServer({ config, logger: new Logger({ level: 'silent', toConsole: false }) });
  await assert.rejects(() => proxy.listen(), (error) => error.code === 'EADDRINUSE');
});
