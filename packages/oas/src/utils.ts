import { isDeepStrictEqual } from 'node:util';

export function formatPathToOAS(path: string): string {
  return path.replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
}

export function formatPathFromOAS(path: string): string {
  return path.replace(/\{([^}]+)\}/g, ':$1');
}

/**
 * Returns the layer stack of an express app or router.
 * - Router instances (express 4 and 5) expose `stack` directly
 * - Express 4 apps keep their router in `_router` (`app.router` throws)
 * - Express 5 apps expose a lazily created `router`
 */
export function getRouterStack(app: any): any[] {
  if (Array.isArray(app?.stack)) return app.stack;
  if (app?._router) return app._router.stack;

  try {
    return app?.router?.stack || [];
  }
  catch {
    // Express 4 apps throw on `app.router` before any route is registered
    return [];
  }
}

const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Identity of an array item for merging purposes.
 * Parameters are unique by name + location, other named entries (tags, etc.) by name.
 */
function identityOf(item: unknown): string | null {
  if (!isPlainObject(item) || typeof item.name !== 'string') return null;
  return typeof item.in === 'string' ? `${item.in}:${item.name}` : item.name;
}

function mergeArrays(original: any[], updates: any[]): any[] {
  const result = original.slice();

  for (const item of updates) {
    const id = identityOf(item);
    if (id !== null) {
      const needle = result.findIndex(existing => identityOf(existing) === id);
      if (needle >= 0) {
        result[needle] = mergeDefinitions(result[needle], item);
        continue;
      }
    }

    // Skip exact duplicates so that merging the same definition twice is a no-op
    if (!result.some(existing => isDeepStrictEqual(existing, item))) result.push(item);
  }

  return result;
}

/**
 * Deep-merges `updates` over `original` and returns the merged value.
 * - Pure: neither argument is mutated. New objects and arrays are created along the merged paths,
 *   untouched values are shared with the inputs, so the result must be treated as read-only
 * - Objects are merged recursively, named array items are merged by identity,
 *   other array items are appended unless already present
 * - Any other value (primitives, null, type mismatches) replaces the original
 * - Merging the same updates multiple times yields the same result
 */
export function mergeDefinitions(original: any, updates: any): any {
  if (updates === undefined) return original;
  if (Array.isArray(original) && Array.isArray(updates)) return mergeArrays(original, updates);
  if (!isPlainObject(updates)) return updates;

  const result = isPlainObject(original) ? { ...original } : {};

  for (const key of Object.keys(updates)) {
    // Assigning these keys would change the prototype of the result
    if (unsafeKeys.has(key)) continue;
    result[key] = Object.hasOwn(result, key) ? mergeDefinitions(result[key], updates[key]) : updates[key];
  }

  return result;
}
