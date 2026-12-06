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

export interface CapturedResponse {
  statusCode: number
  headers: Record<string, unknown>
  body: unknown
}

/**
 * Creates a stand-in for an express Response that records what the route sends.
 * `onSend` is called once, with the first response sent.
 */
export function createMockResponse(req, locals: Record<string, unknown>, onSend: (response: CapturedResponse) => void) {
  const headers: Record<string, unknown> = {};

  const res = {
    req,
    locals,
    statusCode: 200,
    headersSent: false,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    set(field: string | Record<string, unknown>, value?: unknown) {
      if (typeof field === 'object') Object.entries(field).forEach(([key, val]) => res.set(key, val));
      else headers[field.toLowerCase()] = value;
      return res;
    },
    header(field, value?) {
      return res.set(field, value);
    },
    setHeader(field: string, value: unknown) {
      res.set(field, value);
      return res;
    },
    append(field: string, value: unknown) {
      const key = field.toLowerCase();
      const previous = headers[key];
      headers[key] = previous === undefined ? value : ([] as unknown[]).concat(previous, value);
      return res;
    },
    get(field: string) {
      return headers[field.toLowerCase()];
    },
    getHeader(field: string) {
      return res.get(field);
    },
    removeHeader(field: string) {
      delete headers[field.toLowerCase()];
    },
    type(value: string) {
      return res.set('content-type', value);
    },
    json(body?: unknown) {
      return send(body);
    },
    send(body?: unknown) {
      return send(Buffer.isBuffer(body) ? body.toString('utf8') : body);
    },
    end(body?: unknown) {
      return send(typeof body === 'function' ? undefined : body);
    },
    sendStatus(code: number) {
      res.statusCode = code;
      return send(undefined);
    },
  };

  function send(body: unknown) {
    if (!res.headersSent) {
      res.headersSent = true;
      onSend({ statusCode: res.statusCode, headers, body });
    }
    return res;
  }

  return res;
}
