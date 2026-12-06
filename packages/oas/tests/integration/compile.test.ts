import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express5 from 'express';
import express4 from 'express4';
import type { AddressInfo, Server } from 'node:net';
import { definition, router as OASRouter } from '../../src/index.ts';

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

async function getDocs(server: Server) {
  const { port } = server.address() as AddressInfo;
  const req = await fetch(`http://localhost:${port}/docs`);
  assert.strictEqual(req.status, 200);
  return req.json();
}

const userDefinition = () => ({
  description: 'Get a User by Id',
  tags: ['users'],
  parameters: [
    { name: 'id', in: 'path' as const, type: 'string', required: true },
    { $ref: '#/components/parameters/trace' },
  ],
  responses: { default: { description: 'A user' } },
});

for (const [label, express] of versions) {
  describe(`OAS compile (${label})`, () => {
    let server: Server | null;

    afterEach(async () => {
      if (server) await new Promise(resolve => server!.close(resolve));
      server = null;
    });

    test('should work without a spec', async () => {
      const app = express();
      const OAS = OASRouter(app);

      app.get('/user/:id', definition(userDefinition()), (req, res) => res.json({}));
      app.get('/docs', OAS.documentation);
      OAS.compile();
      server = await listen(app);

      const docs = await getDocs(server);
      assert.strictEqual(docs.openapi, '3.1.0');
      assert.deepStrictEqual(docs.paths['/user/{id}'].get, userDefinition());
    });

    test('should produce the same documentation when compiled multiple times', async () => {
      const app = express();
      const OAS = OASRouter(app, { info: { title: 'API' }, tags: [{ name: 'users' }], paths: {} });

      app.get('/user/:id', definition(userDefinition()), (req, res) => res.json({}));
      app.get('/docs', OAS.documentation);

      OAS.compile();
      server = await listen(app);
      const first = await getDocs(server);

      OAS.compile();
      OAS.compile();
      const third = await getDocs(server);

      assert.deepStrictEqual(third, first);
      assert.deepStrictEqual(third.paths['/user/{id}'].get, userDefinition());
    });

    test('should pick up routes added between compiles', async () => {
      const app = express();
      const OAS = OASRouter(app);

      app.get('/user/:id', definition(userDefinition()), (req, res) => res.json({}));
      app.get('/docs', OAS.documentation);
      OAS.compile();

      app.delete('/user/:id', definition({ description: 'Delete a user' }), (req, res) => res.json({}));
      OAS.compile();
      server = await listen(app);

      const docs = await getDocs(server);
      assert.deepStrictEqual(Object.keys(docs.paths['/user/{id}']), ['get', 'delete']);
    });

    test('should not mutate the spec or the route definitions', async () => {
      const spec = {
        paths: { '/user/{id}': { get: { description: 'From spec', parameters: [{ name: 'id', in: 'path', required: false }] } } },
      };
      const route = { parameters: [{ name: 'id', in: 'path' as const, required: true }] };
      const specSnapshot = structuredClone(spec);
      const routeSnapshot = structuredClone(route);

      const app = express();
      const OAS = OASRouter(app, spec);
      app.get('/user/:id', definition(route), (req, res) => res.json({}));
      app.get('/docs', OAS.documentation);
      OAS.compile();
      OAS.compile();
      server = await listen(app);

      const docs = await getDocs(server);
      assert.deepStrictEqual(spec, specSnapshot);
      assert.deepStrictEqual(route, routeSnapshot);
      assert.deepStrictEqual(docs.paths['/user/{id}'].get, {
        description: 'From spec',
        parameters: [{ name: 'id', in: 'path', required: true }],
      });
    });

    test('should validate requests using the latest compiled spec', async () => {
      const app = express();
      const OAS = OASRouter(app);

      app.get('/item/:id', definition({ parameters: [{ name: 'id', in: 'path', type: 'number' }] }), OAS.validation, (req, res) => res.json({ ok: true }));
      OAS.compile();
      OAS.compile();
      server = await listen(app);
      const { port } = server.address() as AddressInfo;

      assert.strictEqual((await fetch(`http://localhost:${port}/item/12`)).status, 200);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/abc`)).status, 400);
    });
  });
}
