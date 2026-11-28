# LAN solution template

Nest on Bun plus an Angular app, compiled into one binary. Decision and rules: `docs/architecture/adr/ADR-001-bun-compile-runtime.md`.

## Commands

All commands run from the repository root after `pnpm install`.

```bash
pnpm nx run api-gateway:serve        # API alone under bun --watch, port 3000 (PORT overrides); no build step
pnpm nx run web:serve                # Angular dev server, proxies /api to http://localhost:3000
pnpm nx run web:build                # Angular production build into apps/web/dist/web/browser
pnpm nx run api-gateway:compile      # web:build, then bun build --compile into dist/api-gateway
pnpm nx run api-gateway-e2e:e2e      # compile, then black-box bun test against the binary
pnpm nx run-many -t typecheck        # typecheck every project
```

`web:serve` was not run end to end; the other commands above were run and passed.
