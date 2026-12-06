import Express from 'express';
import { STATUS_CODES } from 'node:http';
import { JSONRPCErrorCode, JSONRPCErrorException, JSONRPCServer } from 'json-rpc-2.0';
import { createMockResponse, getRouterStack } from './utils.ts';
import type { CapturedResponse } from './utils.ts';

interface MCPRouter {
  compile: () => void
}

type ToolInvoker = (args: Record<string, unknown>, req) => Promise<CapturedResponse>;

const DEFAULT_TIMEOUT = 30_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Builds the request seen by a route when it is invoked as a tool.
 * It inherits from the incoming MCP request (headers, `req.get()`, `req.ip`, anything set by
 * app-level middleware such as `req.user`...) and exposes the tool arguments as
 * `req.body`, `req.params` and `req.query`.
 */
function createToolRequest(req, route, method: string, args: Record<string, unknown>) {
  const toolReq = Object.create(req);
  // defineProperty is required: some of these are getters on the express request prototype
  const define = (key: string, value: unknown) => Object.defineProperty(toolReq, key, { value, writable: true, configurable: true, enumerable: true });

  define('method', method.toUpperCase());
  define('route', route);
  define('body', args);
  define('params', { ...args });
  define('query', { ...args });

  return toolReq;
}

/**
 * Returns a copy of a route layer that runs `handle` instead. The original layer is untouched.
 */
function withHandle(layer, handle) {
  return Object.create(layer, { handle: { value: handle, writable: true, configurable: true, enumerable: true } });
}

/**
 * Express 4 layers ignore the promises returned by handlers, so a rejected async handler would never
 * reach the error middleware (and crash the process with an unhandled rejection).
 * Wraps the handler, keeping its arity which express uses to tell error handlers apart.
 */
function forwardRejections(layer) {
  const handle = layer.handle;
  const forward = (result, next) => {
    if (result && typeof result.then === 'function') result.then(undefined, error => next(error ?? new Error('Rejected promise')));
  };

  return withHandle(layer, handle.length === 4
    ? (err, req, res, next) => forward(handle(err, req, res, next), next)
    : (req, res, next) => forward(handle(req, res, next), next));
}

/**
 * Invokes a route through express' own `route.dispatch`: every middleware registered on the route
 * for that method runs in order (authentication, validation, ...), then the final handler.
 * When the tool definition provides its own `handler`, it replaces the route's final handler.
 * The route is never modified: dispatch runs on a derived route whose stack is a per-call copy.
 */
function createRouteInvoker(route, definitionLayer, definition): ToolInvoker {
  const method: string = definitionLayer.method || Object.keys(route.methods || {}).find(name => name !== '_all') || 'post';

  function buildStack() {
    let stack = route.stack.slice();

    // Express 5 layers (router 2.x) handle returned promises themselves
    if (stack.some(layer => typeof layer.handleRequest !== 'function')) stack = stack.map(forwardRejections);

    if (definition.handler) {
      const finalIndex = stack.findLastIndex(layer => (!layer.method || layer.method === method) && layer.handle.length !== 4);
      stack[finalIndex] = withHandle(stack[finalIndex], (req, res, next) => {
        Promise.resolve()
          .then(() => definition.handler(req.body, req))
          .then(value => res.json(value), next);
      });
    }

    return stack;
  }

  return (args, req) => {
    const { promise, resolve, reject } = Promise.withResolvers<CapturedResponse>();
    const locals = { ...req.res?.locals };
    const toolRoute = Object.create(route, { stack: { value: buildStack(), enumerable: true } });
    const toolReq = createToolRequest(req, toolRoute, method, args);
    const toolRes = createMockResponse(toolReq, locals, resolve);
    toolReq.res = toolRes;

    toolRoute.dispatch(toolReq, toolRes, (err) => {
      if (err && err !== 'router') reject(err);
      else resolve({ statusCode: 404, headers: {}, body: 'The tool route did not send a response' });
    });

    return promise;
  };
}

function createHandlerInvoker(handler): ToolInvoker {
  return (args, req) => Promise.resolve()
    .then(() => handler(args, req))
    .then(body => ({ statusCode: 200, headers: {}, body }));
}

function withTimeout<T>(promise: Promise<T>, timeout: number, name: string): Promise<T> {
  if (!Number.isFinite(timeout) || timeout <= 0) return promise;

  let timer: NodeJS.Timeout;
  const expired = new Promise<never>((resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`Tool "${name}" timed out after ${timeout}ms`), { status: 504, expose: true })), timeout);
  });

  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

function toText(body: unknown, statusCode: number): string {
  if (typeof body === 'string') return body;
  if (body === undefined) return statusCode >= 400 ? (STATUS_CODES[statusCode] || 'Error') : '';
  return JSON.stringify(body) ?? '';
}

function toToolResult(tool, { statusCode, body }: CapturedResponse) {
  const isError = statusCode >= 400;
  const result: Record<string, unknown> = { content: [{ type: 'text', text: toText(body, statusCode) }] };

  if (isError) result.isError = true;
  else if (tool.outputSchema && isPlainObject(body)) result.structuredContent = body;

  return result;
}

function toErrorResult(error) {
  const status = Number(error?.status || error?.statusCode) || 500;
  // Like express' default error handler, only expose messages of client errors or explicitly exposed errors
  const exposed = (status < 500 || error?.expose) && typeof error?.message === 'string' && error.message;

  return { content: [{ type: 'text', text: exposed || STATUS_CODES[status] || 'Internal Server Error' }], isError: true };
}

function publicTool(tool) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { handler, ...definition } = tool;
  return definition;
}

export default function router(expressApp: Express.Application, spec: any = {}): MCPRouter {
  if (!spec?.serverInfo) throw new Error('serverInfo is missing from MCP config.');

  const timeout: number = spec.timeout ?? DEFAULT_TIMEOUT;

  // Internal state, rebuilt on every compile
  let tools: Record<string, any> = {};
  let invokers: Record<string, ToolInvoker> = {};

  function registerConfigTools() {
    tools = {};
    invokers = {};
    for (const tool of spec.tools || []) {
      tools[tool.name] = tool;
      const handler = spec.handlers?.[tool.name] || tool.handler;
      if (handler) invokers[tool.name] = createHandlerInvoker(handler);
    }
  }

  registerConfigTools();

  const server = new JSONRPCServer({
    // Protocol errors (unknown tool, invalid params) are expected and already returned to the client
    errorListener: (message, error) => {
      if (!(error instanceof JSONRPCErrorException)) console.warn(message, error);
    },
  });

  server.addMethod('initialize', () => ({
    protocolVersion: '2024-11-05',
    capabilities: {
      tools: {
        listChanged: false,
      },
    },
    serverInfo: spec.serverInfo,
  }));

  server.addMethod('tools/list', () => ({ tools: Object.values(tools).map(publicTool) }));

  server.addMethod('tools/call', async (params, req) => {
    const name = params?.name;
    const args = params?.arguments ?? {};

    if (typeof name !== 'string' || !Object.hasOwn(tools, name)) {
      throw new JSONRPCErrorException(`Unknown tool: ${name}`, JSONRPCErrorCode.InvalidParams);
    }

    if (!isPlainObject(args)) {
      throw new JSONRPCErrorException('Tool arguments must be an object', JSONRPCErrorCode.InvalidParams);
    }

    const invoke = invokers[name];
    if (!invoke) return { content: [{ type: 'text', text: `Tool "${name}" has no handler` }], isError: true };

    try {
      const response = await withTimeout(invoke(args, req), timeout, name);
      return toToolResult(tools[name], response);
    }
    catch (error) {
      return toErrorResult(error);
    }
  });

  function compile() {
    registerConfigTools();

    const stack = getRouterStack(expressApp);

    // Scan routes for definition middleware
    for (let i = 0; i < stack.length; i++) {
      const route = stack[i].route;
      if (route) {
        const definitionPlugin = route.stack.find(middleware => middleware.handle.name === 'MCPDefinition');
        if (definitionPlugin) {
          const definition = definitionPlugin.handle();

          tools[definition.name] = definition;
          invokers[definition.name] = createRouteInvoker(route, definitionPlugin, definition);
        }
      }
    }
  }

  expressApp.post(spec.basePath || '/mcp', Express.json(), (req, res) => {
    server.receive(req.body, req).then((jsonRPCResponse) => {
      if (jsonRPCResponse) res.json(jsonRPCResponse);
      else res.sendStatus(204);
    }, () => {
      if (res.headersSent) return;
      res.status(500).json({ jsonrpc: '2.0', id: req.body?.id ?? null, error: { code: JSONRPCErrorCode.InternalError, message: 'Internal error' } });
    });
  });

  return { compile };
}
