import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express5 from 'express';
import express4 from 'express4';
import type { AddressInfo, Server } from 'node:net';
import { router } from '../../src/index.ts';

const versions = [['express 5', express5], ['express 4', express4]] as const;

for (const [label, express] of versions) {
  describe(`MCP protocol (${label})`, () => {
    let server: Server | null;
    let url: string;

    beforeEach(async () => {
      const app = express();
      const MCP = router(app, { serverInfo: { name: 'test', version: '1.0.0' }, allowedOrigins: ['https://app.example.com/'] });
      MCP.compile();

      server = await new Promise<Server>((resolve, reject) => {
        const listening = app.listen(0, err => (err ? reject(err) : resolve(listening)));
      });
      url = `http://localhost:${(server.address() as AddressInfo).port}/mcp`;
    });

    afterEach(async () => {
      if (server) await new Promise(resolve => server!.close(resolve));
      server = null;
    });

    async function post(body: unknown, headers: Record<string, string> = {}) {
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    }

    async function initialize(protocolVersion?: string) {
      const res = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: { name: 'client', version: '1' } } });
      return (await res.json()).result.protocolVersion;
    }

    test('should accept the protocol versions it supports', async () => {
      for (const version of ['2025-06-18', '2025-03-26', '2024-11-05']) assert.strictEqual(await initialize(version), version);
    });

    test('should propose its latest version for unsupported or missing versions', async () => {
      assert.strictEqual(await initialize('1999-01-01'), '2025-06-18');
      assert.strictEqual(await initialize(), '2025-06-18');
    });

    test('should answer ping with an empty result', async () => {
      const res = await post({ jsonrpc: '2.0', id: 7, method: 'ping' });
      assert.deepStrictEqual(await res.json(), { jsonrpc: '2.0', id: 7, result: {} });
    });

    test('should accept requests with a supported MCP-Protocol-Version header', async () => {
      const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'MCP-Protocol-Version': '2025-06-18' });
      assert.strictEqual(res.status, 200);
    });

    test('should reject requests with an unsupported MCP-Protocol-Version header', async () => {
      const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'MCP-Protocol-Version': '1999-01-01' });
      assert.strictEqual(res.status, 400);
      assert.strictEqual((await res.json()).error.code, -32600);
    });

    test('should acknowledge notifications with 202', async () => {
      const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
      assert.strictEqual(res.status, 202);
    });

    test('should accept requests without an Origin header', async () => {
      const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' });
      assert.strictEqual(res.status, 200);
    });

    test('should accept requests from allowed origins', async () => {
      const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://app.example.com' });
      assert.strictEqual(res.status, 200);
    });

    test('should refuse requests from other origins with 403', async () => {
      for (const origin of ['http://localhost:3000', 'https://evil.example.com', 'null']) {
        const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: origin });
        assert.strictEqual(res.status, 403, origin);
        assert.strictEqual((await res.json()).error.code, -32600);
      }

      assert.strictEqual((await fetch(url, { headers: { Origin: 'https://evil.example.com' } })).status, 403);
    });

    test('should answer GET with 405 as it does not offer a server-sent event stream', async () => {
      const res = await fetch(url);
      assert.strictEqual(res.status, 405);
      assert.strictEqual(res.headers.get('allow'), 'POST');
    });
  });

  describe(`MCP allowed origins wildcard (${label})`, () => {
    test('should accept every origin', async () => {
      const app = express();
      router(app, { serverInfo: { name: 'test', version: '1.0.0' }, allowedOrigins: ['*'] }).compile();
      const server = await new Promise<Server>((resolve, reject) => {
        const listening = app.listen(0, err => (err ? reject(err) : resolve(listening)));
      });

      try {
        const res = await fetch(`http://localhost:${(server.address() as AddressInfo).port}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Origin': 'https://anything.example.com' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
        });
        assert.strictEqual(res.status, 200);
      }
      finally {
        await new Promise(resolve => server.close(resolve));
      }
    });
  });
}
