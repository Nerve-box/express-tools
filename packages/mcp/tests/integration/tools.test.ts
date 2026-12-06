import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express5 from 'express';
import express4 from 'express4';
import type { AddressInfo, Server } from 'node:net';
import { router, definition } from '../../src/index.ts';

const versions = [['express 5', express5], ['express 4', express4]] as const;

async function listen(app): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, (err) => {
      if (err) reject(err);
      else resolve(server);
    });
    server.once('error', reject);
  });
}

for (const [label, express] of versions) {
  describe(`MCP tool invocation (${label})`, () => {
    let app;
    let MCP;
    let server: Server | null;
    let calls: string[];

    async function rpc(method: string, params?: unknown, headers: Record<string, string> = {}) {
      const { port } = server!.address() as AddressInfo;
      const req = await fetch(`http://localhost:${port}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      assert.strictEqual(req.status, 200);
      return req.json();
    }

    async function call(name: string, args?: unknown, headers?: Record<string, string>) {
      return rpc('tools/call', args === undefined ? { name } : { name, arguments: args }, headers);
    }

    const inputSchema = { type: 'object' as const, properties: {} };

    function requireAuth(req, res, next) {
      calls.push('auth');
      if (req.get('authorization') !== 'Bearer secret') return res.status(401).json({ error: 'Unauthorized' });
      req.user = { name: 'alice' };
      return next();
    }

    beforeEach(() => {
      calls = [];
      app = express();
      MCP = router(app, {
        serverInfo: { name: 'test', version: '1.0.0' },
        timeout: 200,
        tools: [
          { name: 'config_tool', description: 'Configured tool', inputSchema },
          { name: 'no_handler', inputSchema },
        ],
        handlers: {
          config_tool: (args, req) => ({ args, header: req.get('x-test') }),
        },
      });
    });

    afterEach(async () => {
      if (server) await new Promise(resolve => server!.close(resolve));
      server = null;
    });

    describe('route middleware', () => {
      beforeEach(async () => {
        app.post('/whoami', definition({ name: 'whoami', inputSchema }), requireAuth, (req, res) => {
          calls.push('handler');
          res.json({ user: req.user.name, body: req.body, params: req.params, query: req.query });
        });

        app.post('/custom', definition({
          name: 'custom',
          inputSchema,
          handler: async (args, req) => ({ args, user: req.user.name }),
        }), requireAuth, () => {
          throw new Error('The route handler should be replaced by the custom handler');
        });

        MCP.compile();
        server = await listen(app);
      });

      test('should run route middleware and refuse unauthorized calls', async () => {
        const data = await call('whoami', { a: 1 });

        assert.deepStrictEqual(calls, ['auth']);
        assert.strictEqual(data.result.isError, true);
        assert.strictEqual(data.result.content[0].text, JSON.stringify({ error: 'Unauthorized' }));
      });

      test('should run the handler with the MCP request context when authorized', async () => {
        const data = await call('whoami', { a: 1 }, { authorization: 'Bearer secret' });

        assert.deepStrictEqual(calls, ['auth', 'handler']);
        assert.strictEqual(data.result.isError, undefined);
        assert.deepStrictEqual(JSON.parse(data.result.content[0].text), {
          user: 'alice',
          body: { a: 1 },
          params: { a: 1 },
          query: { a: 1 },
        });
      });

      test('should run route middleware before a custom definition handler', async () => {
        const refused = await call('custom', { a: 1 });
        assert.strictEqual(refused.result.isError, true);

        const data = await call('custom', { a: 1 }, { authorization: 'Bearer secret' });
        assert.deepStrictEqual(JSON.parse(data.result.content[0].text), { args: { a: 1 }, user: 'alice' });
      });
    });

    describe('handlers', () => {
      beforeEach(async () => {
        app.post('/zero', definition({ name: 'zero', inputSchema }), (req, res) => res.json(0));
        app.post('/false', definition({ name: 'false', inputSchema }), (req, res) => res.json(false));
        app.post('/send', definition({ name: 'send', inputSchema }), (req, res) => res.set('x-foo', 'bar').status(201).send('created'));
        app.post('/status', definition({ name: 'status', inputSchema }), (req, res) => res.sendStatus(404));
        app.post('/throws', definition({ name: 'throws', inputSchema }), () => {
          throw new Error('database password is hunter2');
        });
        app.post('/client-error', definition({ name: 'client_error', inputSchema }), (req, res, next) => {
          next(Object.assign(new Error('Missing field'), { status: 400 }));
        });
        app.post('/rejects', definition({ name: 'rejects', inputSchema }), async () => {
          throw Object.assign(new Error('Async failure'), { status: 422 });
        });
        app.post('/falls-through', definition({ name: 'falls_through', inputSchema }), (req, res, next) => next());
        app.post('/hangs', definition({ name: 'hangs', inputSchema }), () => {});
        app.post('/structured', definition({
          name: 'structured',
          inputSchema,
          outputSchema: { type: 'object', properties: { sum: { type: 'number' } } },
        }), (req, res) => res.json({ sum: req.body.a + req.body.b }));
        app.post('/error-middleware', definition({ name: 'error_middleware', inputSchema }), () => {
          throw new Error('boom');
        }, (err, req, res, next) => { // eslint-disable-line @typescript-eslint/no-unused-vars
          res.status(418).json({ handled: err.message });
        });

        MCP.compile();
        server = await listen(app);
      });

      test('should keep falsy results', async () => {
        assert.strictEqual((await call('zero')).result.content[0].text, '0');
        assert.strictEqual((await call('false')).result.content[0].text, 'false');
      });

      test('should always return text content as a string', async () => {
        const data = await call('send');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: 'created' }] });
      });

      test('should flag error status codes', async () => {
        const data = await call('status');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: 'Not Found' }], isError: true });
      });

      test('should not leak server error messages', async () => {
        const data = await call('throws');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: 'Internal Server Error' }], isError: true });
      });

      test('should expose client error messages', async () => {
        const data = await call('client_error');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: 'Missing field' }], isError: true });
      });

      test('should handle rejected promises', async () => {
        const data = await call('rejects');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: 'Async failure' }], isError: true });
      });

      test('should run route error middleware', async () => {
        const data = await call('error_middleware');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: '{"handled":"boom"}' }], isError: true });
      });

      test('should report routes that never respond', async () => {
        const data = await call('falls_through');
        assert.strictEqual(data.result.isError, true);
      });

      test('should time out routes that hang', async () => {
        const data = await call('hangs');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: 'Tool "hangs" timed out after 200ms' }], isError: true });
      });

      test('should return structured content when an output schema is defined', async () => {
        const data = await call('structured', { a: 2, b: 3 });
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: '{"sum":5}' }], structuredContent: { sum: 5 } });
      });
    });

    describe('configured tools', () => {
      beforeEach(async () => {
        MCP.compile();
        server = await listen(app);
      });

      test('should call configured handlers with (args, req) and use their return value', async () => {
        const data = await call('config_tool', { a: 1 }, { 'x-test': 'yes' });
        assert.deepStrictEqual(JSON.parse(data.result.content[0].text), { args: { a: 1 }, header: 'yes' });
      });

      test('should report tools without a handler', async () => {
        const data = await call('no_handler');
        assert.strictEqual(data.result.isError, true);
      });

      test('should not expose handlers in tools/list', async () => {
        const data = await rpc('tools/list');
        assert.deepStrictEqual(data.result.tools, [
          { name: 'config_tool', description: 'Configured tool', inputSchema },
          { name: 'no_handler', inputSchema },
        ]);
      });
    });

    describe('invalid calls', () => {
      beforeEach(async () => {
        app.post('/noop', definition({ name: 'noop', inputSchema }), (req, res) => res.json(req.body));

        MCP.compile();
        server = await listen(app);
      });

      test('should return an invalid params error for unknown tools', async () => {
        const data = await call('does_not_exist', {});
        assert.strictEqual(data.error.code, -32602);
      });

      test('should return an invalid params error for non-object arguments', async () => {
        const data = await call('noop', [1, 2]);
        assert.strictEqual(data.error.code, -32602);
      });

      test('should accept calls without arguments', async () => {
        const data = await call('noop');
        assert.deepStrictEqual(data.result, { content: [{ type: 'text', text: '{}' }] });
      });
    });

    describe('route support', () => {
      beforeEach(async () => {
        const renamed = definition({ name: 'renamed', inputSchema });
        Object.defineProperty(renamed, 'name', { value: 'a' });
        app.post('/renamed', renamed, (req, res) => res.json('renamed'));

        // A function that merely shares the name is not a definition
        app.post('/impostor', function MCPDefinition(req, res, next) {
          next();
        }, (req, res) => res.json('impostor'));

        app.route('/item')
          .get(definition({ name: 'get_item', inputSchema }), (req, res) => res.json(`${req.method} item`))
          .post(definition({ name: 'create_item', inputSchema }), (req, res) => res.json(`${req.method} item`));

        app.all('/any', definition({ name: 'any', inputSchema }), (req, res) => res.json(`${req.method} any`));
        app.route('/route-all').all(definition({ name: 'route_all', inputSchema })).get((req, res) => res.json(`${req.method} route-all`));

        app.post(['/first', '/second'], definition({ name: 'array_path', inputSchema }), (req, res) => res.json('array'));
        app.post(/^\/regex$/, definition({ name: 'regex_path', inputSchema }), (req, res) => res.json('regex'));

        MCP.compile();
        server = await listen(app);
      });

      test('should detect definitions by symbol, not by function name', async () => {
        const data = await rpc('tools/list');
        const names = data.result.tools.map(tool => tool.name);

        assert.ok(names.includes('renamed'));
        assert.strictEqual(names.length, 9);
        assert.strictEqual((await call('renamed')).result.content[0].text, 'renamed');
      });

      test('should register every definition of a chained route with its own method', async () => {
        assert.strictEqual((await call('get_item')).result.content[0].text, 'GET item');
        assert.strictEqual((await call('create_item')).result.content[0].text, 'POST item');
      });

      test('should register app.all() definitions once and invoke them with POST', async () => {
        const data = await rpc('tools/list');
        assert.strictEqual(data.result.tools.filter(tool => tool.name === 'any').length, 1);
        assert.strictEqual((await call('any')).result.content[0].text, 'POST any');
      });

      test('should invoke route.all() definitions with the method of the route', async () => {
        assert.strictEqual((await call('route_all')).result.content[0].text, 'GET route-all');
      });

      test('should support array and RegExp route paths', async () => {
        assert.strictEqual((await call('array_path')).result.content[0].text, 'array');
        assert.strictEqual((await call('regex_path')).result.content[0].text, 'regex');
      });
    });

    describe('compile', () => {
      test('should produce the same tools when called multiple times', async () => {
        app.post('/noop', definition({ name: 'noop', inputSchema }), (req, res) => res.json(req.body));

        MCP.compile();
        MCP.compile();
        server = await listen(app);

        const data = await rpc('tools/list');
        assert.deepStrictEqual(data.result.tools.map(tool => tool.name), ['config_tool', 'no_handler', 'noop']);
      });
    });
  });
}
