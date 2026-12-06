import type Express from 'express';
import type { OpenApiSpecification } from 'swagger-route-validator';
import { expressRequestValidation, validate } from 'swagger-route-validator';
import { OAS_DEFINITION } from './definition.ts';
import { expandExpressPath, getRouterStack, isExpress4Route, mergeDefinitions, routePaths, stripBasePath, withoutPathParams } from './utils.ts';

interface OASRouter {
  compile: () => void
  documentation: (req, res, next) => void
  validation: (req, res, next) => void
  validateObject: (obj, schema) => unknown[]
}

interface Spec extends Partial<OpenApiSpecification> {
  basePath?: string
  components?: any
}

/** Operations an OpenAPI 3.x path item can describe */
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

export default function router(expressApp: Express.Application, spec: Spec = {}): OASRouter {
  // basePath is not an OpenAPI 3 field: it is stripped from route paths and documented as the default server
  const { basePath: rawBasePath, ...openapiSpec } = spec;
  const basePath = (rawBasePath || '').replace(/\/+$/, '');

  // User spec merged over the defaults. mergeDefinitions is pure, so neither this nor the user spec is ever mutated.
  let base = mergeDefinitions({
    openapi: '3.1.0',
    info: {},
    servers: [],
    paths: {},
    components: {},
    tags: [],
  }, openapiSpec);

  if (basePath && !base.servers?.length) base = { ...base, servers: [{ url: basePath }] };

  // Spec served by the documentation and used for validation. Rebuilt from base by every compile.
  let state = base;

  /** OpenAPI path variants of a route; express 4 and 5 path syntaxes differ */
  function toOASPaths(route) {
    const express4 = isExpress4Route(route);
    return routePaths(route.path).flatMap(path => expandExpressPath(stripBasePath(path, basePath), express4));
  }

  function compile() {
    let next = base;

    for (const layer of getRouterStack(expressApp)) {
      const route = layer.route;
      if (!route) continue;

      // RegExp paths have no OpenAPI equivalent and are skipped
      const variants = toOASPaths(route);

      // A route can hold several definitions: app.route('/x').get(definition(a), h).post(definition(b), h)
      for (const routeLayer of route.stack) {
        const definition = routeLayer.handle?.[OAS_DEFINITION];
        if (!definition) continue;

        // route.all() layers have no method, app.all() adds one layer per http method known to node.
        // Only the methods an OpenAPI path item can describe are documented.
        const methods = routeLayer.method ? [routeLayer.method].filter(method => HTTP_METHODS.includes(method)) : HTTP_METHODS;
        if (!methods.length) continue;

        for (const { path, omitted } of variants) {
          const operation = withoutPathParams(definition, omitted);
          next = mergeDefinitions(next, { paths: { [path]: Object.fromEntries(methods.map(method => [method, operation])) } });
        }
      }
    }

    state = next;
  }

  function documentation(req, res) {
    res.json(state);
  }

  function validation(req, res, next) {
    if (!req.route) throw new Error('Request validation middleware must be added to a route');

    const method = req.method.toLowerCase();
    const has = (name: string) => req.params?.[name] !== undefined;

    // Express serves HEAD requests with the GET handlers when the route has no HEAD handler
    const findOperation = (path: string) => state.paths?.[path]?.[method] || (method === 'head' ? state.paths?.[path]?.get : undefined);

    // Prefer the path variant matching the request parameters (optional parts present or not)
    const candidates = toOASPaths(req.route);
    const matching = candidates.filter(v => v.params.every(has) && !v.omitted.some(has));
    for (const { path } of [...matching, ...candidates]) {
      const matchingSpec = findOperation(path);
      if (matchingSpec) return expressRequestValidation(matchingSpec, state)(req, res, next);
    }

    throw new Error(`Request validation middleware added, but no definition could be found for ${req.method} ${String(req.route.path)}`);
  }

  function validateObject(obj, schema) {
    return validate(schema, obj, state);
  }

  return { compile, documentation, validation, validateObject };
}
