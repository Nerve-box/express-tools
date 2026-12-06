# Express tools MCP compatibility

*Bring your Express API to the modern web*

Expose existing Express routes as MCP tools with no handler changes.

- Express v4 and v5 compatible - no wrappers or monkey-patching
- Model Context Protocol (MCP) support via JSON-RPC 2.0
- Expose your Express routes as AI-accessible tools
- Automatic tool registration and discovery

## Getting started

### Installation

```bash
npm i @express-tools/mcp
```

### Usage

Add the MCP router to your express app:

```javascript
import express from 'express';
import { definition, router as MCPRouter } from '@express-tools/mcp';

const server = express();
server.use(express.json()); // Parses JSON bodies of regular HTTP calls

// Creates an MCP server
const MCP = MCPRouter(server, {
  serverInfo: {
    name: 'my-express-server',
    version: '1.0.0',
  },
  basePath: '/mcp',
});
```

The MCP router automatically:
- Sets up a JSON-RPC 2.0 endpoint at the specified `basePath` (default: `/mcp`)
- Implements the MCP protocol methods: `initialize`, `ping`, `tools/list`, `tools/call`
- Scans your routes for MCP tool definitions on `compile()`, to be called once all routes are registered

Register the MCP router after your global middleware (authentication, rate limiting...): the MCP endpoint is a regular `POST` route created when `MCPRouter` is called, so only the middleware registered before it applies to it.

## Defining MCP Tools

### Using the definition middleware

The definition middleware enables you to expose Express routes as MCP tools. The same route handler serves both standard HTTP requests and MCP tool calls:

```javascript
server.post('/calculate', definition({
  name: 'calculate',
  description: 'Performs basic arithmetic operations',
  inputSchema: {
    type: 'object',
    properties: {
      operation: {
        type: 'string',
        enum: ['add', 'subtract', 'multiply', 'divide'],
      },
      a: { type: 'number' },
      b: { type: 'number' },
    },
    required: ['operation', 'a', 'b'],
  },
}), (req, res) => {
  const { operation, a, b } = req.body;
  let result;

  switch (operation) {
    case 'add': result = a + b; break;
    case 'subtract': result = a - b; break;
    case 'multiply': result = a * b; break;
    case 'divide': result = a / b; break;
  }

  res.json(result);
});
```

**How it works:**

- When called via **HTTP POST**, `req.body` contains the JSON payload
- When called via **MCP**, the tool arguments are automatically mapped to `req.body` (and to `req.params` / `req.query`)
- MCP calls go through the whole route: middleware registered on the route (authentication, validation...) runs before the handler, exactly as it does for HTTP
- The tool request inherits from the MCP HTTP request, so headers, `req.get()` and anything set by app-level middleware (e.g. `req.user`) are available
- Whatever the route sends (`res.json()`, `res.send()`, `res.end()`...) becomes the tool result. Responses with a status of 400 or more, errors and timeouts are reported as tool errors (`isError: true`); messages of 5xx errors are not exposed
- This unified approach means you write one handler for both access methods

Tools can also provide their own `handler(args, req)`, which replaces the route handler for MCP calls; its return value is the tool result. Tool calls time out after 30 seconds by default, configurable with the `timeout` option (in milliseconds, `0` to disable).

### Browser clients

To protect against DNS rebinding attacks, requests carrying an `Origin` header (i.e. sent from a browser) are refused with `403` unless their origin is listed in the `allowedOrigins` option, e.g. `allowedOrigins: ['https://app.example.com']`. Requests without an `Origin` header, such as those from desktop and server-side MCP clients, are always accepted. Use `['*']` to allow every origin.

## MCP Protocol

The router automatically handles the MCP protocol methods:

- **`initialize`**: Negotiates the protocol version (`2025-06-18`, `2025-03-26` or `2024-11-05`), returns server info and capabilities
- **`ping`**: Returns an empty result
- **`tools/list`**: Returns all registered tools
- **`tools/call`**: Executes a tool by name with provided arguments

All communication happens via JSON-RPC 2.0 over the configured endpoint.

### Example: Complete Server

Here's a complete example showing multiple tools:

```javascript
import express from 'express';
import { definition, router as MCPRouter } from '@express-tools/mcp';

const server = express();
server.use(express.json());

const MCP = MCPRouter(server, {
  serverInfo: {
    name: 'my-tools-server',
    version: '1.0.0',
  },
  basePath: '/mcp',
});

// Math calculator tool
server.post('/calculate', definition({
  name: 'calculate',
  description: 'Performs arithmetic calculations',
  inputSchema: {
    type: 'object',
    properties: {
      operation: { type: 'string', enum: ['add', 'subtract', 'multiply', 'divide'] },
      a: { type: 'number' },
      b: { type: 'number' },
    },
    required: ['operation', 'a', 'b'],
  },
}), (req, res) => {
  const { operation, a, b } = req.body;
  let result;

  switch (operation) {
    case 'add': result = a + b; break;
    case 'subtract': result = a - b; break;
    case 'multiply': result = a * b; break;
    case 'divide': result = a / b; break;
  }

  res.json(result);
});

// Greeting tool
server.post('/greet', definition({
  name: 'greet',
  description: 'Greets a person by name',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string' },
    },
    required: ['name'],
  },
}), (req, res) => {
  const { name } = req.body;
  res.json(`Hello, ${name}!`);
});

MCP.compile();

server.listen(3000, () => {
  console.log('MCP server running on http://localhost:3000');
  console.log('MCP endpoint: http://localhost:3000/mcp');
});
```

## Contributing

Please do! This project is all about facilitating collaboration on complex projects and we intend to set the example ourselves.
If you want to contribute, feel free to ping @fed135.

## License

Apache-2.0 - 2026
