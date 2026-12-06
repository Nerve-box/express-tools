import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPathToOAS, formatPathFromOAS, mergeDefinitions } from './utils.ts';

describe('Utils', () => {
  describe('formatPathToOAS', () => {
    test('should convert a valid express-type path to OAS format', () => {
      assert.strictEqual(formatPathToOAS('/foo/:id'), '/foo/{id}');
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
