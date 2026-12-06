# OAS Example - Simple API

This example demonstrates how to use the `@express-tools/oas` package to add OpenAPI support to an Express application.

## Features

- OpenAPI 3.1.0 specification
- Request and object validation
- Auto-generated documentation endpoint
- RESTful user management API

## Installation

From the repository root:

```bash
npm install
npm run build
cd examples/oas
```

The example imports the package from its build output, so `npm run build` is needed after changing the package sources.

## Running the Example

```bash
npm start
```

Node 24+ runs the TypeScript file directly, `node simple-api.ts` works as well.

## Usage

Once running, the server will be available at `http://localhost:3000`

### View API Documentation

```bash
curl http://localhost:3000/docs
```

This returns the complete OpenAPI specification including all route definitions.

### List all users

```bash
curl http://localhost:3000/users
```

### Get a specific user

```bash
curl http://localhost:3000/users/1
```

### Create a new user

```bash
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Charlie","email":"charlie@example.com","age":35}'
```

### Test validation (should fail)

```bash
# Missing required field 'email'
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Invalid User"}'
```

## Key Concepts

### 1. Router Setup

```typescript
import { router as OASRouter, definition } from '@express-tools/oas';

const app = express();
app.use(express.json()); // Parses JSON bodies, needed to validate them

const OAS = OASRouter(app, {
  openapi: '3.1.0',
  info: { title: 'My API', version: '1.0.0' },
  components: { /* schemas */ }
});
```

### 2. Route Definitions

```typescript
app.get('/users/:id',
  definition({
    summary: 'Get a user by ID',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    responses: {
      200: {
        description: 'User found',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
      },
    },
  }),
  (req, res) => { /* handler */ }
);

OAS.compile(); // Once all routes are registered
```

### 3. Validation

```typescript
// Validates path, query, header and cookie parameters and the request body against the route definition
app.post('/users', definition({ /* ... */ }), OAS.validation, (req, res) => { /* handler */ });
```

### 4. Documentation

```typescript
app.get('/docs', OAS.documentation);  // Returns the OpenAPI spec as JSON
```

## Next Steps

- Add more complex schemas with nested objects
- Implement authentication with security schemes
- Add more HTTP methods (PUT, PATCH, DELETE)
- Integrate with Swagger UI for visual documentation
