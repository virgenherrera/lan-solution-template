# Runtime architecture options for small devices

Goal (owner, 2026-12-04): find the most performant architecture for small devices (a Raspberry Pi, an old laptop with little RAM) that still lets a downstream product do what it needs: customizable extension logic and companion apps over a LAN. Nothing below is decided. Each row is an idea, what was measured for it and what is still open. The deciding evidence is linux/arm64 under a 512 MB cap with per-process PSS, never macOS numbers.

| # | Idea | Owner's words (Spanish) | Evidence | State |
|---|---|---|---|---|
| O1 | Every app is a Nest app with one flavor: the runtime a standalone context, the API gateway an HTTP app, the extension host a microservice. | "TODA app es una app de nest solo que con algun sabor" | the extension host is a plain class today; Nest microservice over Bun not tried (`@nestjs/microservices` is external in ADR-001) | open |
| O2 | Only the runtime (the sidecar) is a compiled binary and the only thing that loads Bun. | "solamente el sidecar\|runtime son los que hacen build binario" | [r1-js-services](../evidence/r1-js-services.md): the gateway as a JS bundle booted under a runtime binary and answered `/api/health` 200 | measured |
| O3 | Every other app is one monolithic JS file (`bun build`, no `--compile`) loaded with `import()` by role. | "las otras apps hacen build js (1 solo archivo monolitico)" | same evidence: 82 to 84 MB PSS in total against 105 MB for the single compiled binary; the extension host 12 MB against 33 MB; the gateway 63 MB against 45 MB (cause not verified, `--bytecode` was not used on the runtime) | measured, gateway weight open |
| O4 | One child process per service, restarted when it falls, automatically and on demand. | "que spawnee o childee los procesos de los servicios", "que reinicie servicios caidos en auto o ondemand" | automatic restart with a budget exists; on demand does not (stdin only accepts `shutdown`); Workers instead of processes: 47 MB against 46 MB PSS in a toy test on linux/arm64, no saving | automatic: built; on demand: open |
| O5 | Migrations run before the main service starts. | "que se asegure de correr las migraciones ANTES de lanzar el servicio principal" | done in `SuperviseCommand` and as a one-shot role in the spike | built |
| O6 | Load balancing across gateway instances. | "que haga load balance" | `node:http` ignores `reusePort` in Bun (oven-sh/bun#43690, not reproduced here); one SQLite file across processes: not verified | open |

The previous tree (`archive/pre-bun-reset`, `apps/sea-runtime/src/sea-entry.ts`) already loaded each role with `import('sea-services/<id>.js')`. The Bun rewrite imports every role statically (O3 above is the difference).
