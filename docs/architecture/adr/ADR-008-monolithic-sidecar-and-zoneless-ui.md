# ADR-008: One monolithic sidecar binary that supervises, balances if needed and serves; a zoneless signals UI

- Status: accepted as direction (2026-12-07, owner). Built: the single compiled binary with a supervisor and two children, and the zoneless UI. Built 2026-12-07: `ctl restart` and `ctl status`. Not built: load balancing (not scheduled; see decision 3 and [edge-pos-market-research](../../evidence/edge-pos-market-research.md)).
- Date: 2026-12-07
- Relates to: [ADR-001](ADR-001-bun-compile-runtime.md), [ADR-002](ADR-002-desktop-csp-and-sidecar.md), [ADR-006](ADR-006-http-same-origin-on-the-lan.md) decision 6; evidence [r1-js-services](../../evidence/r1-js-services.md), [r2-load-balance](../../evidence/r2-load-balance.md), [r2-load-balance-keepalive](../../evidence/r2-load-balance-keepalive.md), [r2-ctl-restart](../../evidence/r2-ctl-restart.md), [r2-cold-start](../../evidence/r2-cold-start.md).

## Owner's words (2026-12-07)

"quiero que el sidecar sea un binario UNICO monolitico, que sea balanceador de carga (if any), que lance todos los servicios cuando sea server) y todo lo demas... y que la ui funcione super optima con algunas zoneless con signals"

## Decision

1. **The sidecar is one monolithic compiled binary** (`bun build --compile`, ADR-001). The layouts that split it into a runtime plus JS service bundles (R2 variants b, c and d, [runtime-options.md](../runtime-options.md) O2 and O3) stay measured and are not chosen: they save 7 to 23 MB of PSS (b: 82 to 84 MB, d: 98.4 MB, against 105 MB) and cost 1.08x to 1.79x cold start ([r2-cold-start](../../evidence/r2-cold-start.md)).
2. **The same binary holds every role** and picks it by argv, as today (`--service <name>`). In server mode its supervisor launches every service of the registry (`gateway`, `extension-host`) and restarts them. The supervisor started with no arguments is the server mode: it launches every service of the registry, and a test pins that (`extension-host.e2e.test.ts`: both children run). No separate switch is planned until a second mode exists (for example a client that only connects to a remote server); that is a decision of 2026-12-07, open to the owner's veto.
3. **Load balancing: not built, not scheduled (2026-12-07, after [edge-pos-market-research](../../evidence/edge-pos-market-research.md)).** One gateway instance per site; the sidecar has no balancer. No market source shows a product balancing replicas of its server on one machine, SQLite keeps one writer, and the proxy costs a third process and has no failover ([r2-load-balance](../../evidence/r2-load-balance.md) line 26). Reopen only when, on the target device, one gateway holds 90% of one CPU core or more for 60 s or more with p95 above the owner's latency target at peak terminal load (method in the evidence page). If reopened, the measured candidate is a TCP proxy owned by the supervisor: 500/500 in 20 of 20 runs with keep-alive clients ([r2-load-balance-keepalive](../../evidence/r2-load-balance-keepalive.md)); it balances connections, not requests. First load run (laptop, not the target device, [single-gateway-load](../../evidence/single-gateway-load.md)): the exact vector scan saturates one core at about 300 requests per second, health reaches 46,612 and writes 2,446 per second; this does not reopen the decision, because the trigger is defined on the target device at peak terminal load, and neither is measured. Requests per second of one gateway on small hardware: not verified.
4. **On-demand restart** of a service (`ctl restart <service>` over a unix socket owned by the supervisor) is the control channel to add: new pid in 6 of 6 runs, restart budget untouched ([r2-ctl-restart](../../evidence/r2-ctl-restart.md)). Built in the product (`ctl restart`, `ctl status`; [overview.md](../overview.md), Control channel), 8 black-box tests.
5. **The UI is Angular without zone.js and driven by signals.** `provideZonelessChangeDetection()` is set in `apps/web/src/app/app.config.ts`; the build has no polyfills and no `zone.js` dependency; state is read and written through `signal()` (`apps/web/src/app/app.ts`). Reproduce: `pnpm nx run web:build --skip-nx-cache && pnpm nx run web:test:types --skip-nx-cache` (both pass, 2026-12-07), then `grep -c zone.js apps/web/package.json pnpm-workspace.yaml apps/web/angular.json` prints 0 for each. The initial bundle is 129.34 kB raw, 37.75 kB estimated transfer. This repository only enables the mode; UI performance is the Angular project's concern and is out of scope here.

## Consequences

- Parity rules P1 to P7 (one binary by argv, supervisor migrates once, per-child restart budget, JSON status lines on stdout, process-group stop, ready after listen, black-box E2E) stay as they are; items 3 and 4 add behavior and change none of them.
- The Tauri sidecar slot ([ADR-002](ADR-002-desktop-csp-and-sidecar.md)) is unchanged.
- Every number above comes from Linux arm64 containers or one Mac; none is a Raspberry Pi time.

## Not verified

- The proxy inside the product binary.
