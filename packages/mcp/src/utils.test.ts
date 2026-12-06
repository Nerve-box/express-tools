import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express5 from 'express';
import express4 from 'express4';
import { createMockResponse, getRouterStack } from './utils.ts';
import type { CapturedResponse } from './utils.ts';

describe('getRouterStack', () => {
  for (const [label, express] of [['express 5', express5], ['express 4', express4]] as const) {
    test(`should return the routes of an app (${label})`, () => {
      const app = express();
      assert.deepStrictEqual(getRouterStack(app), []);

      app.get('/foo', (req, res) => res.end());
      assert.ok(getRouterStack(app).some(layer => layer.route?.path === '/foo'));
    });

    test(`should return the routes of a router (${label})`, () => {
      const router = express.Router();
      router.get('/foo', (req, res) => res.end());
      assert.ok(getRouterStack(router).some(layer => layer.route?.path === '/foo'));
    });
  }
});

describe('createMockResponse', () => {
  function capture() {
    const sent: CapturedResponse[] = [];
    const res = createMockResponse({}, {}, response => sent.push(response));
    return { res, sent };
  }

  test('should capture the status, headers and body of the first response only', () => {
    const { res, sent } = capture();

    res.status(201).set({ 'X-Foo': 'bar' }).append('X-Foo', 'baz').json({ ok: true });
    res.status(500).send('ignored');

    assert.deepStrictEqual(sent, [{ statusCode: 201, headers: { 'x-foo': ['bar', 'baz'] }, body: { ok: true } }]);
    assert.strictEqual(res.headersSent, true);
  });

  test('should convert buffers to strings', () => {
    const { res, sent } = capture();
    res.send(Buffer.from('hello'));
    assert.strictEqual(sent[0].body, 'hello');
  });

  test('should support sendStatus', () => {
    const { res, sent } = capture();
    res.sendStatus(404);
    assert.deepStrictEqual(sent, [{ statusCode: 404, headers: {}, body: undefined }]);
  });
});
