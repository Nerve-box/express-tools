# Changelog

## [v0.0.5]

### Changes

- Exports a single bundled file (`esbuild`)
- Updated SRV and route schema entrypoint (no longer accepts top level route in overrides)
- Deprecated the `response` validator method (too hacky), instead surfaced plain object valiudation from SRV, augmented with the full spec object
- Ensured MCP uses all of a route's middleware stack
- Added MCP tool call timeout
- Fixed schema merge error in OAS 

## [v0.0.4] - Test pre-release

commit [#]()

## [v0.0.3] - HOTFIX

commit [#]()

### HOTFIX

- Fixed built transpiled code to use .js extension.
- Added check step in build pipeline to prevent issue again.

## [v0.0.2] - 2026-02-19

commit [#]()

### Minor changes

- Bumped dependencies.
- Removed undici in favor of built-in fetch and jest in favor of built-in test runner.

### Bug fixes
- Fixed definition middleware checking for compatibility with APM tools.

## [v0.0.1] - 2025-10-24

commit [#]()

- Initial versions of the MCP and OpenAPI plugins
