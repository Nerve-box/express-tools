import { OpenApiSpecification } from 'swagger-route-validator';
import { Request, RequestHandler } from 'express';

/**
 * OpenAPI parameter definition
 */
export interface OASParameter {
  /** Parameter name */
  name: string
  /** Parameter location (path, query, header, cookie, body) */
  in: 'path' | 'query' | 'header' | 'cookie' | 'body'
  /** Parameter description */
  description?: string
  /** Whether the parameter is required */
  required?: boolean
  /** Parameter type (OpenAPI 2.0 style) */
  type?: string
  /** Parameter schema (OpenAPI 3.0 style) */
  schema?: Record<string, unknown>
  /** Parameter format */
  format?: string
  /** Default value */
  default?: unknown
  /** Example value */
  example?: unknown
}

/**
 * OpenAPI response definition
 */
export interface OASResponse {
  /** Response description */
  description?: string
  /** Response schema */
  schema?: Record<string, unknown>
  /** Response headers */
  headers?: Record<string, unknown>
  /** Response examples */
  examples?: Record<string, unknown>
  /** Response content (OpenAPI 3.0 style) */
  content?: Record<string, unknown>
}

/**
 * OpenAPI operation definition (method-level)
 */
export interface OASOperation {
  /** Operation summary */
  summary?: string
  /** Operation description */
  description?: string
  /** Operation ID */
  operationId?: string
  /** Tags for this operation */
  tags?: string[]
  /** Parameters for this operation */
  parameters?: OASParameter[]
  /** Request body definition */
  requestBody?: {
    description?: string
    required?: boolean
    content?: Record<string, unknown>
  }
  /** Responses for this operation */
  responses?: {
    [statusCode: string]: OASResponse
  }
  /** Whether this operation is deprecated */
  deprecated?: boolean
  /** Security requirements for this operation */
  security?: Array<Record<string, string[]>>
  /** External documentation */
  externalDocs?: {
    description?: string
    url: string
  }
}

/**
 * Route definition that can contain multiple HTTP methods
 */
export interface OASRouteDefinition {
  get?: OASOperation
  post?: OASOperation
  put?: OASOperation
  patch?: OASOperation
  delete?: OASOperation
  options?: OASOperation
  head?: OASOperation
}

/**
 * Definition override can be either:
 * - A single operation (for use with specific method routes like app.get())
 * - A route definition with multiple methods (for use with app.route())
 */
export type RouteDefinitionOverride = OASOperation | OASRouteDefinition;

/**
 * OpenAPI specification with components
 */
export interface OASSpec extends Partial<OpenApiSpecification> {
  /**
   * Base path of the API (e.g., '/api'). It is stripped from the start of route paths
   * ('/api/users' is documented as '/users') and documented as the default server when `servers` is empty.
   */
  basePath?: string
  /** OpenAPI components (schemas, responses, parameters, etc.) */
  components?: {
    schemas?: Record<string, unknown>
    responses?: Record<string, unknown>
    parameters?: Record<string, unknown>
    examples?: Record<string, unknown>
    requestBodies?: Record<string, unknown>
    headers?: Record<string, unknown>
    securitySchemes?: Record<string, unknown>
    links?: Record<string, unknown>
    callbacks?: Record<string, unknown>
    [key: string]: unknown
  }
  /** OpenAPI version */
  openapi?: string
  /** API information */
  info?: {
    title?: string
    version?: string
    description?: string
    termsOfService?: string
    contact?: {
      name?: string
      url?: string
      email?: string
    }
    license?: {
      name?: string
      url?: string
    }
  }
  /** Server definitions */
  servers?: Array<{
    url: string
    description?: string
    variables?: Record<string, unknown>
  }>
  /** API paths */
  paths?: Record<string, OASRouteDefinition>
  /** Tags */
  tags?: Array<{
    name: string
    description?: string
    externalDocs?: {
      description?: string
      url: string
    }
  }>
  /** External documentation */
  externalDocs?: {
    description?: string
    url: string
  }
}

/**
 * Express router enhanced with OAS functionality
 */
export interface OASRouter {
  /**
   * Scans the routes for definitions and builds the OpenAPI specification.
   * Call it once all routes are registered; calling it again picks up routes added since.
   */
  compile: () => void
  /** Route handler responding with the compiled specification as JSON */
  documentation: (req, res, next) => void
  /** Middleware validating the request against the route definition. Must come after the definition middleware. */
  validation: (req, res, next) => void
  /** Validates a value against a schema, which can reference the spec components. Returns the list of errors. */
  validateObject: (obj: unknown, schema: Record<string, unknown>) => unknown[]
}

/**
 * Express Request extended with OAS context
 */
export interface OASRequest extends Request {
  /**
   * The OpenAPI specification for this request context
   * @internal
   */
  _oas?: OASSpec
}

declare module '@express-tools/oas' {
  /**
   * Define or override OpenAPI metadata for a route.
   *
   * @param override - The OpenAPI operation or route definition
   * @returns Express middleware that stores the definition for scanning
   *
   * @example
   * ```typescript
   * server.get('/user/:id', definition({
   *   description: 'Get a user by ID',
   *   parameters: [{
   *     name: 'id',
   *     in: 'path',
   *     required: true,
   *     schema: { type: 'string' }
   *   }],
   *   responses: {
   *     200: {
   *       description: 'The user',
   *       content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } }
   *     }
   *   }
   * }), (req, res) => {
   *   // handler
   * });
   * ```
   */
  export function definition(override: RouteDefinitionOverride): RequestHandler;

  /**
   * Add OpenAPI functionality to an Express app or router.
   * Routes are scanned for definitions when `compile()` is called.
   * @param expressApp - Your express application
   * @param spec - OpenAPI specification (optional)
   * @returns OASRouter
   *
   * @example
   * ```typescript
   * const server = express();
   *
   * const OAS = router(server, {
   *   info: {
   *     title: 'My API',
   *     version: '1.0.0'
   *   },
   *   components: {
   *     schemas: {
   *       User: {
   *         type: 'object',
   *         properties: {
   *           id: { type: 'string' },
   *           name: { type: 'string' }
   *         }
   *       }
   *     }
   *   }
   * });
   *
   * // ...route definitions
   *
   * OAS.compile();
   * server.get('/openapi.json', OAS.documentation);
   * ```
   */
  export function router(expressApp: Express.Application, spec?: OASSpec): OASRouter;

  // Export types for external use
  export type {
    OASParameter,
    OASResponse,
    OASOperation,
    OASRouteDefinition,
    RouteDefinitionOverride,
    OASSpec,
    OASRouter,
    OASRequest,
  };
}
