import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express5 from 'express';
import express4 from 'express4';
import { definition, router as OASRouter } from '../../src/index.ts';

const versions = [['express 5', express5], ['express 4', express4]] as const;

for (const [label, express] of versions) {
  describe(`Nested express router (${label})`, () => {
    let server;
    let app;
    let root;
    let port;
    let OAS;

    beforeEach(() => {
      port = 10000 + Math.round(Math.random() * 10000);

      root = express();
      app = express.Router();
      OAS = OASRouter(app, { basePath: '/api', components: { user: {
        description: 'User model',
        type: 'object',
        properties: {
          id: { type: 'string', required: true },
          name: { type: 'string' },
          age: { type: 'integer' },
        },
      } } });

      root.use('/api', app);
    });

    afterEach(async () => {
      if (server) await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      server = null;
      app = null;
      root = null;
      OAS = null;
    });

    describe('with a non-augmented route', () => {
      beforeEach(async () => {
        app.get('/foo', (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        OAS.compile();
        await new Promise<void>((resolve, reject) => {
          server = root.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should reply with a 200 when calling with the basepath', async () => {
        const req = await fetch(`http://localhost:${port}/api/foo`);
        const response = await req.json();

        assert.strictEqual(req.status, 200);
        assert.strictEqual(response.data, 'Hello world');
      });

      test('should reply with a 404 when calling without the basepath', async () => {
        const req = await fetch(`http://localhost:${port}/foo`);

        assert.strictEqual(req.status, 404);
      });
    });

    describe('with an augmented route, passing the method object', () => {
      beforeEach(async () => {
        app.get('/foo', definition({
          description: 'Get a User by Id',
          parameters: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
            },
          ],
          responses: {
            default: { schema: { $ref: '#/components/user' } },
          },
        }), (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        OAS.compile();
        await new Promise<void>((resolve, reject) => {
          server = root.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should reply with a 200', async () => {
        const req = await fetch(`http://localhost:${port}/api/foo`);

        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.strictEqual(response.data, 'Hello world');
      });
    });

    describe('with validation', () => {
      beforeEach(async () => {
        app.get('/foo/:id', definition({
          description: 'Get a User by Id',
          parameters: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
            },
          ],
          responses: {
            default: { schema: { $ref: '#/components/user' } },
          },
        }), OAS.validation, (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        OAS.compile();
        await new Promise<void>((resolve, reject) => {
          server = root.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should reply with a 200', async () => {
        const req = await fetch(`http://localhost:${port}/api/foo/test`);

        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.strictEqual(response.data, 'Hello world');
      });
    });

    describe('description endpoint', () => {
      beforeEach(async () => {
        app.get('/foo/:id', definition({
          description: 'Get a User by Id',
          parameters: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
              required: true,
            },
          ],
          responses: {
            default: { schema: { $ref: '#/components/user' } },
          },
        }), (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        app.get('/docs', OAS.documentation);

        OAS.compile();
        await new Promise<void>((resolve, reject) => {
          server = root.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should return a valid openapi spec that includes definition overrides', async () => {
        const req = await fetch(`http://localhost:${port}/api/docs`);

        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.deepStrictEqual(response, {
          basePath: '/api',
          components: {
            user: {
              description: 'User model',
              properties: {
                age: {
                  type: 'integer',
                },
                id: {
                  required: true,
                  type: 'string',
                },
                name: {
                  type: 'string',
                },
              },
              type: 'object',
            },
          },
          info: {},
          openapi: '3.1.0',
          paths: {
            '/foo/{id}': {
              get: {
                description: 'Get a User by Id',
                parameters: [
                  {
                    in: 'path',
                    name: 'id',
                    required: true,
                    type: 'string',
                  },
                ],
                responses: {
                  default: {
                    schema: {
                      $ref: '#/components/user',
                    },
                  },
                },
              },
            },
          },
          servers: [],
          tags: [],
        });
      });
    });
  });

  describe(`Flat express router (${label})`, () => {
    let server;
    let app;
    let OAS;
    const port = 10000 + Math.round(Math.random() * 10000);

    beforeEach(() => {
      app = express();
      OAS = OASRouter(app, { basePath: '/api', components: { } });
    });

    afterEach(async () => {
      if (server) await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      app = null;
      OAS = null;
    });

    describe('with a non-augmented route', () => {
      beforeEach(async () => {
        app.get('/api/foo', (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        OAS.compile();

        await new Promise<void>((resolve, reject) => {
          server = app.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should reply with a 200 when calling with the basepath', async () => {
        const req = await fetch(`http://localhost:${port}/api/foo`);
        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.strictEqual(response.data, 'Hello world');
      });

      test('should reply with a 404 when calling without the basepath', async () => {
        const req = await fetch(`http://localhost:${port}/foo`);

        assert.strictEqual(req.status, 404);
      });
    });

    describe('with an augmented route, passing the method object', () => {
      beforeEach(async () => {
        app.get('/api/foo', definition({
          description: 'Get a User by Id',
          parameters: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
            },
          ],
          responses: {
            default: { schema: { $ref: '#/components/user' } },
          },
        }), (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        OAS.compile();

        await new Promise<void>((resolve, reject) => {
          server = app.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should reply with a 200', async () => {
        const req = await fetch(`http://localhost:${port}/api/foo`);

        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.strictEqual(response.data, 'Hello world');
      });
    });

    describe('with validation', () => {
      beforeEach(async () => {
        app.get('/api/foo/:id', definition({
          description: 'Get a User by Id',
          parameters: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
            },
          ],
          responses: {
            default: { schema: { $ref: '#/components/user' } },
          },
        }), OAS.validation, (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        OAS.compile();

        await new Promise<void>((resolve, reject) => {
          server = app.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should reply with a 200', async () => {
        const req = await fetch(`http://localhost:${port}/api/foo/test`);

        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.strictEqual(response.data, 'Hello world');
      });
    });

    describe('description endpoint', () => {
      beforeEach(async () => {
        app.get('/api/foo/bar/:id', definition({
          description: 'Get a User by Id',
          parameters: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
              required: true,
            },
          ],
          responses: {
            default: { schema: { $ref: '#/components/user' } },
          },
        }), (req, res, next) => {
          res.status(200).json({ data: 'Hello world' });
          return next();
        });

        app.get('/docs', OAS.documentation);

        OAS.compile();

        await new Promise<void>((resolve, reject) => {
          server = app.listen(port, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      });

      test('should return a valid openapi spec that includes definition overrides', async () => {
        const req = await fetch(`http://localhost:${port}/docs`);

        const response = await req?.json();

        assert.strictEqual(req.status, 200);
        assert.deepStrictEqual(response, {
          basePath: '/api',
          components: {},
          info: {},
          openapi: '3.1.0',
          paths: {
            '/foo/bar/{id}': {
              get: {
                description: 'Get a User by Id',
                parameters: [
                  {
                    in: 'path',
                    name: 'id',
                    required: true,
                    type: 'string',
                  },
                ],
                responses: {
                  default: {
                    schema: {
                      $ref: '#/components/user',
                    },
                  },
                },
              },
            },
          },
          servers: [],
          tags: [],
        });
      });
    });
  });
}
