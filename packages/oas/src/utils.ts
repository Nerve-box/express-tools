import { isDeepStrictEqual } from 'node:util';
import { parse, type Token } from 'path-to-regexp';

export interface OASPathVariant {
  /** OpenAPI path template, e.g. '/user/{id}' */
  path: string
  /** Path parameters present in this variant */
  params: string[]
  /** Path parameters of optional parts left out of this variant */
  omitted: string[]
}

// Express 4 (path-to-regexp 0.1) tokens: escapes, `/:name(pattern)?` (slash, format dot, pattern and modifiers optional), unnamed `*`
const EXPRESS4_TOKEN = /\\(.)|(\/)?(\.)?:(\w+)(?:\(.*?\))?\*?(\?)?|\*/g;

/**
 * Tokenizes an express 4 path into the token shape path-to-regexp 8 (express 5) produces.
 * An optional parameter becomes a group with its leading slash or dot, custom patterns are dropped
 * and unnamed wildcards are named `0`, `1`... as in req.params.
 */
function parseExpress4Path(path: string): Token[] {
  const tokens: Token[] = [];
  let unnamed = 0;
  let last = 0;

  for (const match of path.matchAll(EXPRESS4_TOKEN)) {
    const [token, escaped, slash = '', format = '', name, optional] = match;
    tokens.push({ type: 'text', value: path.slice(last, match.index) });
    last = match.index + token.length;

    if (escaped !== undefined) tokens.push({ type: 'text', value: escaped });
    else if (token === '*') tokens.push({ type: 'wildcard', name: String(unnamed++) });
    else {
      const param: Token[] = [{ type: 'text', value: slash + format }, { type: 'param', name }];
      if (optional) tokens.push({ type: 'group', tokens: param });
      else tokens.push(...param);
    }
  }

  tokens.push({ type: 'text', value: path.slice(last) });
  return tokens;
}

function expandTokens(tokens: Token[]): OASPathVariant[] {
  let variants: OASPathVariant[] = [{ path: '', params: [], omitted: [] }];

  for (const token of tokens) {
    if (token.type === 'group') {
      const group = expandTokens(token.tokens);
      const groupParams = [...new Set(group.flatMap(g => [...g.params, ...g.omitted]))];
      variants = variants.flatMap(v => [
        { ...v, omitted: [...v.omitted, ...groupParams] },
        ...group.map(g => ({ path: v.path + g.path, params: [...v.params, ...g.params], omitted: [...v.omitted, ...g.omitted] })),
      ]);
    }
    else {
      const text = token.type === 'text' ? token.value : `{${token.name}}`;
      const params = token.type === 'text' ? [] : [token.name];
      variants = variants.map(v => ({ ...v, path: v.path + text, params: [...v.params, ...params] }));
    }
  }

  return variants;
}

/**
 * Converts an express route path to OpenAPI path templates.
 * OpenAPI has no optional segments, so a path with optional parts expands to one variant per combination.
 * - express 5: parsed by path-to-regexp 8, the parser express 5 uses (`:name`, `:"quoted"`, `*wildcard`, `{/:optional}`, `\\x` escapes)
 * - express 4: `:name`, optional parameters `:id?`, custom patterns `:id(\\d+)`, unnamed wildcards `*` (named `0`, `1`... as in req.params)
 */
export function expandExpressPath(path: string, express4 = false): OASPathVariant[] {
  const tokens = express4 ? parseExpress4Path(path) : parse(path).tokens;
  const seen = new Set<string>();
  return expandTokens(tokens)
    .map(v => ({ ...v, path: v.path || '/' }))
    .filter(v => !seen.has(v.path) && seen.add(v.path));
}

/**
 * Express 4 route layers carry the RegExp compiled by path-to-regexp 0.1, express 5 layers don't.
 */
export function isExpress4Route(route: any): boolean {
  return route.stack.some(layer => layer.regexp instanceof RegExp);
}

/**
 * Removes the path parameters of omitted optional parts from a definition.
 */
export function withoutPathParams(definition: any, omitted: string[]): any {
  if (!omitted.length || !Array.isArray(definition?.parameters)) return definition;
  return { ...definition, parameters: definition.parameters.filter(param => !(param?.in === 'path' && omitted.includes(param.name))) };
}

export function formatPathFromOAS(path: string): string {
  return path.replace(/\{([^}]+)\}/g, ':$1');
}

/**
 * Returns the string paths of a route. Express accepts a string, a RegExp or (nested) arrays of both;
 * RegExp paths cannot be represented in OpenAPI and are left out.
 */
export function routePaths(path: unknown): string[] {
  return [path].flat(Infinity).filter((entry): entry is string => typeof entry === 'string');
}

/**
 * Removes `basePath` from the start of `path`, on a segment boundary only: '/api' strips '/api/foo', not '/apiary'.
 * `basePath` must not end with a slash.
 */
export function stripBasePath(path: string, basePath: string): string {
  if (!basePath) return path;
  if (path === basePath) return '/';
  if (path.startsWith(`${basePath}/`)) return path.slice(basePath.length);
  return path;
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
