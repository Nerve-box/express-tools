import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { expandExpressPath, formatPathFromOAS, mergeDefinitions, withoutPathParams } from './utils.ts';

describe('Utils', () => {
  describe('expandExpressPath', () => {
    const paths = (path: string, express4 = false) => expandExpressPath(path, express4).map(v => v.path);

    test('should convert named parameters', () => {
      assert.deepStrictEqual(expandExpressPath('/foo/:id/bar/:other_id'), [{ path: '/foo/{id}/bar/{other_id}', params: ['id', 'other_id'], omitted: [] }]);
    });

    test('should keep paths without parameters', () => {
      assert.deepStrictEqual(paths('/'), ['/']);
      assert.deepStrictEqual(paths('/foo/bar'), ['/foo/bar']);
      assert.deepStrictEqual(paths('/foo:bar'), ['/foo{bar}']);
      assert.deepStrictEqual(paths('/foo:bar', true), ['/foo{bar}']);
    });

    describe('express 5 syntax', () => {
      test('should convert quoted parameter names', () => {
        assert.deepStrictEqual(paths('/:"user-id"/:"a\\"b"'), ['/{user-id}/{a"b}']);
      });

      test('should convert named wildcards', () => {
        assert.deepStrictEqual(expandExpressPath('/files/*filePath'), [{ path: '/files/{filePath}', params: ['filePath'], omitted: [] }]);
      });

      test('should expand optional groups', () => {
        assert.deepStrictEqual(expandExpressPath('/user{/:id}'), [
          { path: '/user', params: [], omitted: ['id'] },
          { path: '/user/{id}', params: ['id'], omitted: [] },
        ]);
      });

      test('should expand nested and successive optional groups', () => {
        assert.deepStrictEqual(paths('/a{/:b{/:c}}'), ['/a', '/a/{b}', '/a/{b}/{c}']);
        assert.deepStrictEqual(paths('/file{.:ext}{/:version}'), ['/file', '/file/{version}', '/file.{ext}', '/file.{ext}/{version}']);
        assert.deepStrictEqual(paths('{/:id}'), ['/', '/{id}']);
      });

      test('should unescape escaped characters', () => {
        assert.deepStrictEqual(paths('/a\\{b\\}/\\:c/\\*'), ['/a{b}/:c/*']);
      });

      test('should reject invalid paths, as express 5 does', () => {
        assert.throws(() => expandExpressPath('/user/:id?'), TypeError);
      });
    });

    describe('express 4 syntax', () => {
      test('should expand optional parameters, with their leading slash', () => {
        assert.deepStrictEqual(expandExpressPath('/user/:id?', true), [
          { path: '/user', params: [], omitted: ['id'] },
          { path: '/user/{id}', params: ['id'], omitted: [] },
        ]);
      });

      test('should drop custom parameter patterns', () => {
        assert.deepStrictEqual(paths('/user/:id(\\d+)/:slug([a-z(]+)', true), ['/user/{id}/{slug}']);
        assert.deepStrictEqual(paths('/user/:id(\\d+)?', true), ['/user', '/user/{id}']);
      });

      test('should name unnamed wildcards like req.params', () => {
        assert.deepStrictEqual(paths('/files/*/*', true), ['/files/{0}/{1}']);
      });

      test('should expand optional parameters after a dot', () => {
        assert.deepStrictEqual(paths('/file.:ext?', true), ['/file', '/file.{ext}']);
      });

      test('should keep braces and double colons literal, as express 4 does', () => {
        assert.deepStrictEqual(paths('/a{b}', true), ['/a{b}']);
        assert.deepStrictEqual(paths('/time/12::30', true), ['/time/12:{30}']);
      });
    });
  });

  describe('withoutPathParams', () => {
    const definition = { description: 'd', parameters: [{ name: 'id', in: 'path' }, { name: 'id', in: 'query' }, { name: 'other', in: 'path' }] };

    test('should remove omitted path parameters only', () => {
      assert.deepStrictEqual(withoutPathParams(definition, ['id']), { description: 'd', parameters: [{ name: 'id', in: 'query' }, { name: 'other', in: 'path' }] });
    });

    test('should return the definition itself when nothing is omitted', () => {
      assert.strictEqual(withoutPathParams(definition, []), definition);
    });
  });

  describe('formatPathFromOAS', () => {
    test('should convert a valid oas-type path to express format', () => {
      assert.strictEqual(formatPathFromOAS('/foo/{id}'), '/foo/:id');
    });
  });

  describe('mergeDefinitions', () => {
    test('should deep merge objects', () => {
      const result = mergeDefinitions({ a: { b: 1, c: 2 } }, { a: { c: 3, d: 4 }, e: 5 });
      assert.deepStrictEqual(result, { a: { b: 1, c: 3, d: 4 }, e: 5 });
    });

    test('should merge named array items with the matching item', () => {
      const result = mergeDefinitions(
        { parameters: [{ name: 'a', in: 'query' }, { name: 'b', in: 'query' }] },
        { parameters: [{ name: 'b', in: 'query', required: true }] },
      );
      assert.deepStrictEqual(result, { parameters: [{ name: 'a', in: 'query' }, { name: 'b', in: 'query', required: true }] });
    });

    test('should treat parameters with the same name in different locations as distinct', () => {
      const result = mergeDefinitions(
        { parameters: [{ name: 'id', in: 'path' }] },
        { parameters: [{ name: 'id', in: 'query' }] },
      );
      assert.deepStrictEqual(result, { parameters: [{ name: 'id', in: 'path' }, { name: 'id', in: 'query' }] });
    });

    test('should append unnamed array items without duplicating them', () => {
      const result = mergeDefinitions(
        { tags: ['a'], parameters: [{ $ref: '#/components/parameters/x' }] },
        { tags: ['a', 'b'], parameters: [{ $ref: '#/components/parameters/x' }, { $ref: '#/components/parameters/y' }] },
      );
      assert.deepStrictEqual(result, {
        tags: ['a', 'b'],
        parameters: [{ $ref: '#/components/parameters/x' }, { $ref: '#/components/parameters/y' }],
      });
    });

    test('should be idempotent', () => {
      const updates = { tags: ['a'], parameters: [{ name: 'id', in: 'path' }, { $ref: '#/x' }], info: { title: 't' } };
      const once = mergeDefinitions({}, updates);
      const twice = mergeDefinitions(mergeDefinitions({}, updates), updates);
      assert.deepStrictEqual(twice, once);
    });

    test('should not mutate its arguments', () => {
      const original = { a: { b: [{ name: 'x', in: 'query' }], c: 1 }, tags: ['a'] };
      const updates = { a: { b: [{ name: 'x', in: 'query', required: true }, { $ref: '#/y' }], d: 2 }, tags: ['b'] };
      const originalSnapshot = structuredClone(original);
      const updatesSnapshot = structuredClone(updates);

      const result = mergeDefinitions(original, updates);

      assert.deepStrictEqual(original, originalSnapshot);
      assert.deepStrictEqual(updates, updatesSnapshot);
      assert.deepStrictEqual(result, {
        a: { b: [{ name: 'x', in: 'query', required: true }, { $ref: '#/y' }], c: 1, d: 2 },
        tags: ['a', 'b'],
      });
    });

    test('should share values that it does not need to merge', () => {
      const shared = { deep: { value: 1 } };
      const result = mergeDefinitions({ kept: shared }, { added: shared });

      assert.strictEqual(result.kept, shared);
      assert.strictEqual(result.added, shared);
    });

    test('should replace values with null, primitives and mismatched types', () => {
      const result = mergeDefinitions(
        { a: { b: 1 }, c: 'text', d: [1], e: { f: 1 } },
        { a: null, c: { nested: true }, d: { g: 1 }, e: [2] },
      );
      assert.deepStrictEqual(result, { a: null, c: { nested: true }, d: { g: 1 }, e: [2] });
    });

    test('should ignore undefined values and prototype keys', () => {
      const result = mergeDefinitions({ a: 1 }, JSON.parse('{"__proto__": {"polluted": true}, "b": 2}'));
      assert.deepStrictEqual(result, { a: 1, b: 2 });
      assert.strictEqual(({} as any).polluted, undefined);
      assert.deepStrictEqual(mergeDefinitions({ a: 1 }, { a: undefined }), { a: 1 });
    });
  });
});
