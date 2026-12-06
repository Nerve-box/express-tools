import type Express from 'express';
import type { OpenApiSpecification } from 'swagger-route-validator';
import { expressRequestValidation, validate } from 'swagger-route-validator';
import { formatPathToOAS, getRouterStack, mergeDefinitions } from './utils.ts';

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

export default function router(expressApp: Express.Application, spec: Spec = {}): OASRouter {
  // User spec merged over the defaults. mergeDefinitions is pure, so neither this nor the user spec is ever mutated.
  const base = mergeDefinitions({
    openapi: '3.1.0',
    info: {},
    servers: [],
    basePath: '/',
    paths: {},
    components: {},
    tags: [],
  }, spec);

  // Spec served by the documentation and used for validation. Rebuilt from base by every compile.
  let state = base;

  if (spec.basePath && spec.basePath !== '/') {
    expressApp.mountpath = spec.basePath;
  }

  function compile() {
    let next = base;
    const stack = getRouterStack(expressApp);

    // Scan routes for definition middleware
    for (let i = 0; i < stack.length; i++) {
      if (stack[i].route) {
        const definitionPlugin = stack[i].route.stack.find(middleware => middleware.handle.name === 'OASDefinition');
        if (definitionPlugin) {
          const override = definitionPlugin.handle();

          let operationId = stack[i].route.path;

          // subtract spec basePath if exists
          if (spec.basePath && spec.basePath !== '/' && operationId.indexOf(expressApp.mountpath) === 0) operationId = operationId.replace(expressApp.mountpath, '');

          next = mergeDefinitions(next, { paths: { [formatPathToOAS(operationId)]: { [definitionPlugin.method]: override } } });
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

    let operationId = formatPathToOAS(req.route.path);
    // subtract spec basePath if exists
    if (state.basePath && state.basePath !== '/' && operationId.indexOf(state.basePath) === 0) operationId = operationId.replace(state.basePath, '');

    const matchingSpec = state.paths?.[operationId]?.[req.method.toLowerCase()];

    if (matchingSpec) return expressRequestValidation(matchingSpec, state)(req, res, next);

    throw new Error(`Request validation middleware added, but no definition could be found for ${operationId}.${req.method.toLowerCase()}`);
  }

  function validateObject(obj, schema) {
    return validate(schema, obj, state);
  }

  return { compile, documentation, validation, validateObject };
}
