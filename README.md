# LAN solution template

Nest on Bun plus an Angular app, compiled into one binary. Decision and rules: `docs/architecture/adr/ADR-001-bun-compile-runtime.md`.

## Commands

All commands run from the repository root after `pnpm install`.

```bash
pnpm nx run api-gateway:serve        # API alone under bun --watch, port 3000 from config/config.json; no build step
pnpm nx run web:serve                # Angular dev server, proxies /api to http://localhost:3000
pnpm nx run web:build                # Angular production build into apps/web/dist/web/browser
pnpm nx run api-gateway:compile      # web:build, then bun build --compile into dist/api-gateway
pnpm nx run api-gateway-e2e:e2e      # compile, then black-box bun test against the binary
pnpm nx run-many -t typecheck        # typecheck every project
```

`web:serve` was not run end to end; the other commands above were run and passed.

## Configuration

The gateway reads `<base>/config/config.json` once at startup. Base is the binary's directory when compiled and the current directory under `bun run`. The file is never created by the app. A missing or invalid file prints `config: <path>: <reason>` on stderr and exits with code 78. There are no environment variables (`PORT` is not read) and no `.env`.

Before `api-gateway:serve`, copy the example (the `config/` directory is git-ignored):

```bash
mkdir -p apps/api-gateway/config && cp apps/api-gateway/config.example.json apps/api-gateway/config/config.json
```

Block `net`: `bind` (IP literal) and `httpPort` (integer 1-65535). Unknown keys are rejected.
