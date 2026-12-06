import { Request, RequestHandler } from 'express';

/**
 * JSON Schema definition for MCP tool schemas
 */
export interface JSONSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'
  properties?: Record<string, JSONSchema>
  items?: JSONSchema
  required?: string[]
  description?: string
  enum?: unknown[]
  default?: unknown
  format?: string
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  pattern?: string
  additionalProperties?: boolean | JSONSchema
  [key: string]: unknown
}

/**
 * MCP tool handler function signature
 * Receives the tool arguments and the Express request context, returns the tool result (or a promise of it)
 */
export type MCPToolHandler<TArgs = Record<string, unknown>, TResult = unknown> = (
  args: TArgs,
  req: Request,
) => TResult | Promise<TResult>;

/**
 * MCP tool definition following the Model Context Protocol specification
 */
export interface MCPToolDefinition {
  /** Unique name for this tool */
  name: string
  /** Human-readable description of what this tool does */
  description?: string
  /** JSON Schema defining the input arguments */
  inputSchema: JSONSchema
  /** JSON Schema defining the output structure */
  outputSchema?: JSONSchema
  /**
   * Optional custom handler function.
   * If provided, this will be called instead of the route handler when invoked via MCP.
   * Other middleware registered on the route (authentication, validation...) still runs before it.
   */
  handler?: MCPToolHandler
}

/**
 * MCP server information
 */
export interface MCPServerInfo {
  /** Server name */
  name: string
  /** Server version */
  version: string
  /** Additional server metadata */
  [key: string]: unknown
}

/**
 * MCP router configuration spec
 */
export interface MCPSpec {
  /** Server identification information (required) */
  serverInfo: MCPServerInfo
  /** Base path for the MCP JSON-RPC endpoint (default: '/mcp') */
  basePath?: string
  /** Predefined tools to register */
  tools?: MCPToolDefinition[]
  /** Predefined handlers for tools */
  handlers?: Record<string, MCPToolHandler>
  /** Maximum duration of a tool call in milliseconds, 0 to disable (default: 30000) */
  timeout?: number
  /**
   * Origins allowed to call the MCP endpoint from a browser, e.g. ['https://app.example.com'].
   * Requests with any other Origin header are refused with 403 (DNS rebinding protection);
   * requests without an Origin header (non-browser clients) are always accepted. Use ['*'] to allow every origin.
   */
  allowedOrigins?: string[]
}

/**
 * Express router enhanced with MCP functionality
 */
export interface MCPRouter {
  /**
   * Compiles the routes
   */
  compile: () => void
}

/**
 * Supported MCP protocol versions. `initialize` echoes the client's version when supported, the latest one otherwise.
 */
export type MCPProtocolVersion = '2025-06-18' | '2025-03-26' | '2024-11-05';

/**
 * MCP initialize response
 */
export interface MCPInitializeResponse {
  protocolVersion: MCPProtocolVersion
  capabilities: {
    tools: {
      listChanged: boolean
    }
  }
  serverInfo: MCPServerInfo
}

/**
 * MCP tools/list response
 */
export interface MCPToolsListResponse {
  tools: MCPToolDefinition[]
}

/**
 * MCP content types
 */
export type MCPContentType = 'text' | 'image' | 'resource';

/**
 * MCP content item
 */
export interface MCPContent {
  type: MCPContentType
  [key: string]: unknown
}

/**
 * MCP tools/call response
 */
export interface MCPToolCallResponse {
  /** A single text item holding the response body (JSON-encoded unless it is a string) */
  content: MCPContent[]
  /** The response body, when the tool has an outputSchema and the body is an object */
  structuredContent?: Record<string, unknown>
  /** Set when the route responded with a status >= 400, threw, or timed out */
  isError?: boolean
}

declare module '@express-tools/mcp' {
  /**
   * Define an MCP tool for a route.
   * The route can be invoked via standard HTTP or through the MCP JSON-RPC endpoint.
   *
   * @param toolDefinition - The MCP tool definition including name, schemas, and optional handler
   * @returns Express middleware that registers the tool for MCP access
   *
   * @example
   * ```typescript
   * server.post('/calculate', definition({
   *   name: 'calculate',
   *   description: 'Performs arithmetic operations',
   *   inputSchema: {
   *     type: 'object',
   *     properties: {
   *       operation: { type: 'string', enum: ['add', 'subtract'] },
   *       a: { type: 'number' },
   *       b: { type: 'number' }
   *     },
   *     required: ['operation', 'a', 'b']
   *   },
   *   outputSchema: {
   *     type: 'object',
   *     properties: {
   *       type: { type: 'string' },
   *       result: { type: 'number' }
   *     }
   *   }
   * }), (req, res) => {
   *   const { operation, a, b } = req.body;
   *   const result = operation === 'add' ? a + b : a - b;
   *   res.json(result);
   * });
   * ```
   *
   * @example With custom handler
   * ```typescript
   * server.post('/search', definition({
   *   name: 'search',
   *   description: 'Search documents',
   *   inputSchema: {
   *     type: 'object',
   *     properties: {
   *       query: { type: 'string' }
   *     }
   *   },
   *   outputSchema: {
   *     type: 'object',
   *     properties: {
   *       type: { type: 'string' },
   *       results: { type: 'array' }
   *     }
   *   },
   *   handler: async (args, req) => {
   *     // Custom logic for MCP invocations
   *     return await searchDocuments(args.query);
   *   }
   * }), (req, res) => {
   *   // Standard HTTP handler
   *   res.json({ message: 'Use MCP for access' });
   * });
   * ```
   */
  export function definition(toolDefinition: MCPToolDefinition): RequestHandler;

  /**
   * Wrap an Express app with Model Context Protocol functionality.
   * Sets up JSON-RPC 2.0 endpoint and implements MCP protocol methods:
   * - initialize: Negotiates the protocol version, returns server info and capabilities
   * - ping: Returns an empty result
   * - tools/list: Lists all registered tools
   * - tools/call: Executes a tool by name
   *
   * @param expressApp - Your express application
   * @param spec - MCP configuration (serverInfo is required)
   * @returns MCPRouter, whose `compile()` registers the tools defined on routes
   *
   * @example Basic setup
   * ```typescript
   * const server = express();
   *
   * const MCP = router(server, {
   *   serverInfo: {
   *     name: 'my-api',
   *     version: '1.0.0'
   *   },
   *   basePath: '/mcp' // Optional, defaults to '/mcp'
   * });
   *
   * // ...route definitions
   *
   * MCP.compile();
   * ```
   *
   * @example With predefined tools
   * ```typescript
   * const server = express();
   *
   * router(server, {
   *   serverInfo: {
   *     name: 'my-api',
   *     version: '1.0.0'
   *   },
   *   tools: [
   *     {
   *       name: 'get_weather',
   *       description: 'Get weather for a location',
   *       inputSchema: {
   *         type: 'object',
   *         properties: {
   *           location: { type: 'string' }
   *         },
   *         required: ['location']
   *       }
   *     }
   *   ],
   *   handlers: {
   *     get_weather: async (args) => {
   *       return { temperature: 72, conditions: 'Sunny' };
   *     }
   *   }
   * }).compile();
   * ```
   */
  export function router(expressApp: Express.Application, spec: MCPSpec): MCPRouter;

  // Export types for external use
  export type {
    JSONSchema,
    MCPToolHandler,
    MCPToolDefinition,
    MCPServerInfo,
    MCPSpec,
    MCPRouter,
    MCPProtocolVersion,
    MCPInitializeResponse,
    MCPToolsListResponse,
    MCPContentType,
    MCPContent,
    MCPToolCallResponse,
  };
}
