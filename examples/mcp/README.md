# MCP Example - Simple Tools Server

This example demonstrates how to use the `@express-tools/mcp` package to add Model Context Protocol support to an Express application, making your API accessible to AI tools.

## Features

- MCP (Model Context Protocol) support via JSON-RPC 2.0
- Expose Express routes as AI-accessible tools
- Automatic tool registration and discovery
- Unified handlers that work for both HTTP and MCP
- Dual access: Same handler serves HTTP and MCP protocol

## Installation

From the repository root:

```bash
npm install
npm run build
cd examples/mcp
```

The example imports the package from its build output, so `npm run build` is needed after changing the package sources.

## Running the Example

```bash
npm start
```

Or directly (Node 24+ runs TypeScript files):

```bash
node index.ts
```

## Usage

Once running, the server will be available at `http://localhost:9001` with the MCP endpoint at `/mcp`

### Initialize MCP Connection

```bash
curl -X POST http://localhost:9001/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
```

Response includes server info and capabilities.

### List Available Tools

```bash
curl -X POST http://localhost:9001/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
```

Returns all registered tools with their schemas.

### Call a Tool

```bash
curl -X POST http://localhost:9001/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc":"2.0",
    "id":3,
    "method":"tools/call",
    "params":{
      "name":"pi_calc",
      "arguments":{"decimals":10}
    }
  }'
```

### Direct HTTP Access

Tools can also be accessed directly via HTTP:

```bash
curl http://localhost:9001/pi/calculate?decimals=50
```

## Available Tools

### pi_calc
Computes the irrational number PI up to a given amount of digits using Machin's formula.

**Input Schema:**
```json
{
  "decimals": {
    "type": "number",
    "description": "The amount of decimals to compute",
    "minimum": 3,
    "maximum": 1000,
    "default": 10
  }
}
```

**Example:**
```bash
# Via MCP
curl -X POST http://localhost:9001/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc":"2.0",
    "id":1,
    "method":"tools/call",
    "params":{"name":"pi_calc","arguments":{"decimals":20}}
  }'

# Via HTTP
curl http://localhost:9001/pi/calculate?decimals=20
```

## Key Concepts

### 1. Router Setup

```typescript
import express from 'express';
import { router as MCPRouter } from '@express-tools/mcp';

const server = express();
server.use(express.json());

const MCP = MCPRouter(server, {
  serverInfo: {
    name: 'math_formulas',
    version: '1.0.0'
  },
  basePath: '/mcp'  // JSON-RPC endpoint (default: '/mcp')
});

// ...route definitions

MCP.compile(); // Once all routes are registered
```

### 2. Tool Definition

Define MCP tools using the `definition` middleware. The same route handler serves both HTTP and MCP requests:

```typescript
server.get('/pi/calculate',
  definition({
    name: 'pi_calc',
    description: 'Computes PI to N decimals',
    inputSchema: {
      type: 'object',
      properties: {
        decimals: { type: 'number', minimum: 3, maximum: 1000 }
      },
      required: ['decimals']
    }
  }),
  (req, res) => {
    // Handler works for both HTTP and MCP calls
    // MCP arguments are automatically mapped to req.body, req.params and req.query
    const result = calculatePi(Number(req.query.decimals));
    res.json(result);
  }
);
```

### 3. Unified Handler Design

**Key Feature:** One handler for both access methods

- **HTTP requests**: `req.params`, `req.query` and `req.body` work as normal
- **MCP calls**: Tool arguments are automatically mapped to `req.body`, `req.params` and `req.query`, and the route's middleware runs before the handler
- **Response**: `res.json()`, `res.send()`... work transparently for both protocols

This means you don't need separate logic for HTTP vs MCP - write your handler once!

## MCP Protocol

This implementation follows the [Model Context Protocol](https://modelcontextprotocol.io/) specification:

- **initialize**: Establishes connection, negotiates the protocol version and exchanges capabilities
- **ping**: Checks that the server is alive
- **tools/list**: Lists all available tools
- **tools/call**: Executes a specific tool with arguments

All communication uses JSON-RPC 2.0 format.

## Next Steps

- Connect to an AI client that supports MCP
- Add more complex tools with file system access
- Implement tool chaining and workflows
- Add authentication to the MCP endpoint
- Integrate with LangChain or other AI frameworks
