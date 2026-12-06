import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express5 from 'express';
import express4 from 'express4';
import type { AddressInfo, Server } from 'node:net';
import { definition, router as OASRouter } from '../../src/index.ts';

const versions = [['express 5', express5], ['express 4', express4]] as const;
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

async function listen(app): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, (err) => {
      if (err) reject(err);
      else resolve(server);
    });
    server.once('error', reject);
  });
}

const ok = (req, res) => res.json({ ok: true });
const idParam = (type: string) => ({ parameters: [{ name: 'id', in: 'path' as const, type }] });

for (const [label, express] of versions) {
  describe(`OAS route support (${label})`, () => {
    let server: Server | null;

    afterEach(async () => {
      if (server) await new Promise(resolve => server!.close(resolve));
      server = null;
    });

    async function start(app, OAS) {
      app.get('/docs', OAS.documentation);
      OAS.compile();
      server = await listen(app);
      const { port } = server.address() as AddressInfo;
      const docs = await (await fetch(`http://localhost:${port}/docs`)).json();
      return { port, docs };
    }

    test('should detect definitions regardless of the middleware function name', async () => {
      const app = express();
      const OAS = OASRouter(app);
      const middleware = definition({ description: 'Renamed' });
      Object.defineProperty(middleware, 'name', { value: 'a' });

      app.get('/renamed', middleware, ok);
      // A function that merely shares the name is not a definition
      app.get('/impostor', function OASDefinition(req, res, next) {
        next();
      }, ok);

      const { docs } = await start(app, OAS);
      assert.deepStrictEqual(docs.paths, { '/renamed': { get: { description: 'Renamed' } } });
    });

    test('should document app.all() and route.all() definitions under every OpenAPI http method', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.all('/any', definition({ description: 'Any method' }), ok);
      app.route('/route-all').all(definition({ description: 'Route all' })).get(ok);

      const { docs } = await start(app, OAS);
      assert.deepStrictEqual(Object.keys(docs.paths['/any']).sort(), HTTP_METHODS.toSorted());
      assert.deepStrictEqual(Object.keys(docs.paths['/route-all']).sort(), HTTP_METHODS.toSorted());
      for (const method of HTTP_METHODS) assert.deepStrictEqual(docs.paths['/any'][method], { description: 'Any method' });
    });

    test('should document every definition of a chained route', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.route('/user/:id')
        .get(definition({ description: 'Get' }), ok)
        .post(definition({ description: 'Create' }), ok)
        .delete(ok);

      const { docs } = await start(app, OAS);
      assert.deepStrictEqual(docs.paths['/user/{id}'], { get: { description: 'Get' }, post: { description: 'Create' } });
    });

    test('should validate each method of a chained route against its own definition', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.route('/item/:id')
        .get(definition(idParam('number')), OAS.validation, ok)
        .post(definition(idParam('string')), OAS.validation, ok);

      const { port } = await start(app, OAS);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/abc`)).status, 400);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/abc`, { method: 'POST' })).status, 200);
    });

    test('should document and validate routes with an array of paths', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.get(['/a/:id', ['/b/:id']], definition(idParam('number')), OAS.validation, ok);

      const { port, docs } = await start(app, OAS);
      assert.deepStrictEqual(Object.keys(docs.paths), ['/a/{id}', '/b/{id}']);
      assert.strictEqual((await fetch(`http://localhost:${port}/b/12`)).status, 200);
      assert.strictEqual((await fetch(`http://localhost:${port}/b/abc`)).status, 400);
    });

    test('should skip RegExp paths without failing', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.get(/^\/regex$/, definition({ description: 'Regex' }), ok);
      app.get(['/listed', /^\/other$/], definition({ description: 'Mixed' }), ok);

      const { port, docs } = await start(app, OAS);
      assert.deepStrictEqual(docs.paths, { '/listed': { get: { description: 'Mixed' } } });
      assert.strictEqual((await fetch(`http://localhost:${port}/regex`)).status, 200);
    });

    test('should validate HEAD requests against the GET definition', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.get('/item/:id', definition(idParam('number')), OAS.validation, ok);

      const { port } = await start(app, OAS);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/12`, { method: 'HEAD' })).status, 200);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/abc`, { method: 'HEAD' })).status, 400);
    });

    test('should prefer an explicit HEAD definition', async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.route('/item/:id')
        .head(definition(idParam('string')), OAS.validation, ok)
        .get(definition(idParam('number')), OAS.validation, ok);

      const { port } = await start(app, OAS);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/abc`, { method: 'HEAD' })).status, 200);
      assert.strictEqual((await fetch(`http://localhost:${port}/item/abc`)).status, 400);
    });

    const optionalPath = label === 'express 5' ? '/user{/:id}' : '/user/:id?';
    test(`should document and validate optional parameters (${optionalPath})`, async () => {
      const app = express();
      const OAS = OASRouter(app);
      app.get(optionalPath, definition({ description: 'Users', ...idParam('number') }), OAS.validation, ok);

      const { port, docs } = await start(app, OAS);
      assert.deepStrictEqual(docs.paths['/user'], { get: { description: 'Users', parameters: [] } });
      assert.deepStrictEqual(docs.paths['/user/{id}'], { get: { description: 'Users', ...idParam('number') } });
      assert.strictEqual((await fetch(`http://localhost:${port}/user`)).status, 200);
      assert.strictEqual((await fetch(`http://localhost:${port}/user/12`)).status, 200);
      assert.strictEqual((await fetch(`http://localhost:${port}/user/abc`)).status, 400);
    });

    if (label === 'express 5') {
      test('should document wildcards and quoted parameter names', async () => {
        const app = express();
        const OAS = OASRouter(app);
        app.get('/files/*filePath', definition({ description: 'File' }), ok);
        app.get('/:"user-id"/profile', definition({ description: 'Profile' }), ok);

        const { docs } = await start(app, OAS);
        assert.deepStrictEqual(Object.keys(docs.paths), ['/files/{filePath}', '/{user-id}/profile']);
      });
    }
    else {
      test('should document wildcards and custom parameter patterns', async () => {
        const app = express();
        const OAS = OASRouter(app);
        app.get('/files/*', definition({ description: 'File' }), ok);
        app.get('/user/:id(\\d+)', definition(idParam('number')), OAS.validation, ok);

        const { port, docs } = await start(app, OAS);
        assert.deepStrictEqual(Object.keys(docs.paths), ['/files/{0}', '/user/{id}']);
        assert.strictEqual((await fetch(`http://localhost:${port}/user/12`)).status, 200);
      });
    }

    describe('basePath', () => {
      test('should strip the basePath on segment boundaries only', async () => {
        const app = express();
        const OAS = OASRouter(app, { basePath: '/api/' });
        app.get('/api', definition({ description: 'Root' }), ok);
        app.get('/api/users/:id', definition(idParam('number')), OAS.validation, ok);
        app.get('/apiary', definition({ description: 'Not under the base path' }), ok);

        const { port, docs } = await start(app, OAS);
        assert.deepStrictEqual(Object.keys(docs.paths), ['/', '/users/{id}', '/apiary']);
        assert.strictEqual((await fetch(`http://localhost:${port}/api/users/abc`)).status, 400);
        assert.strictEqual((await fetch(`http://localhost:${port}/api/users/12`)).status, 200);
      });

      test('should document the basePath as the default server, not as a basePath field', async () => {
        const app = express();
        const OAS = OASRouter(app, { basePath: '/api' });

        const { docs } = await start(app, OAS);
        assert.strictEqual(docs.basePath, undefined);
        assert.deepStrictEqual(docs.servers, [{ url: '/api' }]);
      });

      test('should keep user defined servers', async () => {
        const app = express();
        const OAS = OASRouter(app, { basePath: '/api', servers: [{ url: 'https://example.com/api' }] });

        const { docs } = await start(app, OAS);
        assert.deepStrictEqual(docs.servers, [{ url: 'https://example.com/api' }]);
      });

      test('should not modify the express app', () => {
        const app = express();
        const mountpath = app.mountpath;
        OASRouter(app, { basePath: '/api' });
        assert.strictEqual(app.mountpath, mountpath);
      });
    });
  });
}
