# Architecture invariants

Target architecture, stated by the owner on 2026-12-04. It is what `archive/pre-bun-reset` (`apps/sea-runtime/src/sea-entry.ts`) did with Node SEA, kept with Bun. The tree does not meet every rule yet: the status column says which. A rule marked "not met" is a defect to close, not an option.

| # | Invariant | Owner's words (Spanish) | Status |
|---|---|---|---|
| I1 | Every app is a Nest app with one flavor: the runtime is a standalone application context, the API gateway is an HTTP app, the extension host is a microservice. | "TODA app es una app de nest solo que con algun sabor" | not met: the extension host is a plain class, not a Nest microservice |
| I2 | Only the runtime (the sidecar) is compiled to a binary. It is the only thing that loads Bun. | "solamente el sidecar\|runtime son los que hacen build binario" | not met: `dist/api-gateway` is the gateway compiled together with the supervisor |
| I3 | Every other app builds to one monolithic JS file (`bun build`, no `--compile`). | "las otras apps hacen build js (1 solo archivo monolitico)" | not met |
| I4 | The runtime starts a role by `import()` of that role's bundle. A role never loads code of another role. | "con import" | not met: `main.ts` imports every role statically (the stub extension host measured 33 MB PSS against 12 MB when it loads nothing else) |
| I5 | The runtime spawns one child process per service and restarts fallen ones, automatically and on demand. | "que spawnee o childee los procesos de los servicios", "que reinicie servicios caidos en auto o ondemand" | partly met: automatic restart with a budget exists; on demand does not (stdin only accepts `shutdown`) |
| I6 | Migrations run before the main service starts. | "que se asegure de correr las migraciones ANTES de lanzar el servicio principal" | met for the supervisor in `SuperviseCommand`; the gateway only verifies |
| I7 | The runtime is meant for modest hardware (a Raspberry Pi, an old laptop). Memory is measured on linux/arm64 with per-process PSS, never with macOS numbers. | "dispositivos mucho mas modestos ... el tope inferior en linux como una raspberrypi" | measured in [r1-js-services](../evidence/r1-js-services.md); not verified on real hardware |
| I8 | Load balancing across gateway instances. | "que haga load balance" | open: `node:http` ignores `reusePort` in Bun (oven-sh/bun#43690, not reproduced here); not verified |

Each invariant gets an automatic check in `test:static` in the slice that makes it true, so a regression breaks the gate. Until then the rule is enforced by reading this file.

Evidence for I2 to I4: [r1-js-services](../evidence/r1-js-services.md), 82 to 84 MB PSS in total against 105 MB for the single compiled binary, gateway answering `/api/health` 200 in a 512 MB linux/arm64 container.
