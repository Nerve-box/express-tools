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

import Express from 'express';
import {definition, router as OASRouter} from '@express-tools/oas';

const server = express();

const OAS = OASRouter(server, {
  /* An OpenAPI spec JSON Object*/
});

// Route definitions...

OAS.compile();
server.listen(3000);

```

Before calling `listen` on your Express server you need to `compile` your routes.

The definition middleware enables you to define or override the definition of a route in your spec.

```javascript

server.get('/user/:id', definition({
  description: 'Get a User by Id',
  parameters: [
    { 
      name: 'id',
      in: 'path',
      type: 'string',
    }
  ],
  responses: {
    default: { schema: { $ref: '#/definitions/user' } },
  },
}), (req, res, next) => { /* Your business logic handler */ });


```

The validation middleware uses the fast [swagger-route-validator](https://github.com/fed135/swagger-route-validator) to check that the request matches the spec and overrides. 

```javascript

server.post(
  '/user',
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
