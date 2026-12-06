# Express tools OpenAPI compatibility

*Bring your Express API to the modern web*

- Express v4 and v5 compatible - no wrappers or monkey-patching
- Request/object validation
- Dynamically generated documentation 
- Define or redefine as much of your spec directly in your route definition
- Supports OpenAPI 3.x

## Getting started

### Installation

```bash
npm i @express-tools/oas
```

### Usage

Add the plugin to your express app:

```javascript

import express from 'express';
import { definition, router as OASRouter } from '@express-tools/oas';

const server = express();
server.use(express.json()); // Parses JSON bodies, needed to validate them

const OAS = OASRouter(server, {
  /* An OpenAPI 3.x spec JSON Object, e.g. */
  info: { title: 'My API', version: '1.0.0' },
  components: {
    schemas: {
      User: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
    },
  },
});

// Route definitions...

OAS.compile();
server.listen(3000);

```

Before calling `listen` on your Express server you need to `compile` your routes, once they are all registered. `compile` can be called again to pick up routes added later.

The spec may also contain a `basePath` (e.g. `'/api'`): it is stripped from the start of route paths (`/api/users` is documented as `/users`) and documented as the default server when `servers` is empty.

The definition middleware enables you to define or override the definition of a route in your spec.

Route paths are converted to OpenAPI path templates, for both Express 4 and Express 5 syntax: `/user/:id` becomes `/user/{id}`, and optional parts (`/user{/:id}`, `/user/:id?`) are documented as one path per combination (`/user` and `/user/{id}`). Wildcards become a single parameter (`/files/*filePath` becomes `/files/{filePath}`). Routes defined with a RegExp cannot be documented.

```javascript

server.get('/user/:id', definition({
  description: 'Get a User by Id',
  parameters: [
    {
      name: 'id',
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }
  ],
  responses: {
    200: {
      description: 'The user',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
    },
  },
}), (req, res, next) => { /* Your business logic handler */ });


```

The validation middleware uses the fast [swagger-route-validator](https://github.com/fed135/swagger-route-validator) to check that the request matches the spec and overrides. The route must have a definition, and the validation middleware must come after it.

```javascript

server.post(
  '/user',
  definition({
    description: 'Create a User',
    requestBody: {
      required: true,
      content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
    },
  }),
  OAS.validation,
  (req, res, next) => { /* Your business logic handler */ });

```

You may also run assertions against specific schemas at any point, which will include your definitions. This can be useful if you need to validate responses.

```javascript

  (req, res, next) => {
    const response = { foo: '123' };
    const errors = OAS.validateObject(response, { type: 'object', properties: { foo: { type: 'number' } } });

    if (errors?.length) return res.status(500).end('Response validation failed');
    //...
  }

```

The documentation plugin prints out your spec and all overrides as JSON

```javascript

server.get('/openapi.json', OAS.documentation);

```

## Contributing

Please do! This project is all about facilitating collaboration on complex projects and we intend to set the example ourselves.
If you want to contribute, feel free to ping @fed135.

## License

Apache-2.0 - 2026
