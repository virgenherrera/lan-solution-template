# Documentation index

[Home](../README.md)

Every doc states a fact only when a command or test in this repository reproduces it. Anything unmeasured is written "not verified". Anything planned is written "not built".

## Reading order

1. [reference/README.md](reference/README.md): what a LAN-first solution can and cannot do with these technologies: yes, no or not verified per capability, with the evidence file and the code that proves it. Start here.
2. [../README.md](../README.md): quick start and configuration.
3. [product-scope.md](product-scope.md) and [engineering-rules.md](engineering-rules.md): what this is and the rules that keep it reproducible.
4. [architecture/overview.md](architecture/overview.md): what exists today, each fact with its reproducing command. [architecture/runtime-options.md](architecture/runtime-options.md): the runtime architecture ideas under evaluation, with what is measured.
5. [architecture/adr/ADR-001-bun-compile-runtime.md](architecture/adr/ADR-001-bun-compile-runtime.md): why Bun `build --compile`, and the build rules.
6. [architecture/adr/ADR-002-desktop-csp-and-sidecar.md](architecture/adr/ADR-002-desktop-csp-and-sidecar.md): desktop CSP, sidecar slot and host contract.
7. [architecture/adr/ADR-003-toolchain-split.md](architecture/adr/ADR-003-toolchain-split.md): why Bun runs and compiles, pnpm installs, Nx orchestrates.
8. [architecture/adr/ADR-004-certificate-lifecycle.md](architecture/adr/ADR-004-certificate-lifecycle.md): superseded by ADR-006 on 2026-12-02: the certificate lifecycle (clamp, live renewal, CA warning, orphan key recovery) of the removed generated CA.
9. [architecture/adr/ADR-005-migrations-as-code.md](architecture/adr/ADR-005-migrations-as-code.md): the schema is TypeScript, the SQL is generated at build time, SQLite only (the PostgreSQL part is superseded); the supervisor migrates once and the child verifies.
10. [architecture/adr/ADR-006-http-same-origin-on-the-lan.md](architecture/adr/ADR-006-http-same-origin-on-the-lan.md): direction accepted on 2026-12-02; the gateway part (http by default, https only from configured files, no generated CA) is built, the desktop and sidecar parts are not: plain http and one origin on the LAN, https only from configured files, the PWA parked until browsers trust the certificate, the OS-trust path dropped, the sidecar as a core runtime.
11. [architecture/adr/ADR-007-companion-apps-and-qr-pairing.md](architecture/adr/ADR-007-companion-apps-and-qr-pairing.md): direction accepted on 2026-12-03, not built: companion apps without offline, QR pairing with a per-device token, LAN encryption later in the client.
12. [architecture/gateway-runtime.md](architecture/gateway-runtime.md): runtime contracts of the gateway (read-only child, writer serialization, restart budget, exit codes).
13. [testing/e2e-strategy.md](testing/e2e-strategy.md): how the black-box suite works and how to add a test. [quality-gates.md](quality-gates.md) covers the script names that run it.
14. [roadmap.md](roadmap.md): what the old design had that this tree does not have yet.
15. [evidence/](evidence/): measured gate results G1-G5 that ADR-001 cites the extension probes P1 to P7 ([summary](evidence/extension-probes.md)) and probe I1 cited by ADR-006 ([i1-pinned-https.md](evidence/i1-pinned-https.md)). Reference only, read after the ADRs.

## Index

| Doc | Content |
|---|---|
| [reference/README.md](reference/README.md) | Decision table (yes, no or not verified per capability) and eight pages by capability family, each with measured numbers, limits, evidence links and code excerpts. |
| [../README.md](../README.md) | Commands and the config file contract. |
| [../AGENTS.md](../AGENTS.md) | Rules for agents and contributors: tooling whitelist, test policy, branch and commit rules. |
| [product-scope.md](product-scope.md) | Intent, out of scope, and what earlier designs specified but never built. |
| [engineering-rules.md](engineering-rules.md) | Docs, dependency, TypeScript, Nx, test and git rules, each with the file that shows it. |
| [architecture/runtime-options.md](architecture/runtime-options.md) | Runtime architecture ideas for small devices (O1 to O6), what is measured and what is open. |
| [architecture/overview.md](architecture/overview.md) | Projects, Nx targets, request routing, config contract, base dir rule, compile pipeline. |
| [architecture/diagrams.md](architecture/diagrams.md) | Mermaid diagrams of projects, process tree, sidecar protocol, boot order, restart policy, routing, pairing, discovery, runtime layouts, plugin hosting and gates; each cites the page that proves it. |
| [architecture/platform-options.md](architecture/platform-options.md) | Desktop and mobile as one project or two: documented options only, each statement backed by evidence or "not verified". |
| [architecture/adr/ADR-001-bun-compile-runtime.md](architecture/adr/ADR-001-bun-compile-runtime.md) | Runtime decision, vector search decision, build rules R1-R8, not verified list. |
| [architecture/adr/ADR-002-desktop-csp-and-sidecar.md](architecture/adr/ADR-002-desktop-csp-and-sidecar.md) | Desktop CSP, sidecar slot, host exit codes and what is verified. |
| [architecture/adr/ADR-003-toolchain-split.md](architecture/adr/ADR-003-toolchain-split.md) | Toolchain split: Bun runtime and compiler, pnpm package manager, Nx targets; why `bun install` is not used. |
| [architecture/adr/ADR-004-certificate-lifecycle.md](architecture/adr/ADR-004-certificate-lifecycle.md) | Certificate lifecycle: clamp, live renewal with planned restart, 90-day CA warning, orphan CA key recovery, no automatic CA rotation; defects D1-D5 and not verified list. |
| [architecture/adr/ADR-005-migrations-as-code.md](architecture/adr/ADR-005-migrations-as-code.md) | Migrations as code: TypeScript schema, generated SQL, manifests and expected schema, drift gate, one SQLite runner, supervisor migrates and child verifies; alternatives and not verified list. |
| [architecture/adr/ADR-006-http-same-origin-on-the-lan.md](architecture/adr/ADR-006-http-same-origin-on-the-lan.md) | Direction (gateway part built in T18): plain http and one origin on the LAN, optional https from configured files, PWA parked with the cited evidence, OS-trust path and generated CA dropped, Tauri as desktop shell only, sidecar as core runtime, exit condition; alternatives rejected (pinned key, probe I1) and not verified list K1-K3. |
| [architecture/adr/ADR-007-companion-apps-and-qr-pairing.md](architecture/adr/ADR-007-companion-apps-and-qr-pairing.md) | Direction, not built: companion apps without offline, QR pairing with a per-device token, LAN encryption later in the client; vendor documentation read as the reference; not verified list. |
| [architecture/adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md](architecture/adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md) | Direction (2026-12-07): one monolithic sidecar binary that supervises and launches every service; zoneless signals UI built; on-demand restart built; the balancer is not built and not scheduled. |
| [testing/e2e-strategy.md](testing/e2e-strategy.md) | E2E rules, the current 93 SQLite tests, 3 desktop tests, how to add one, how to run. |
| [quality-gates.md](quality-gates.md) | Echo script system, script taxonomy, workspace matrix, pipeline order, pre-commit and pre-push split. |
| [ci-guide.md](ci-guide.md) | Commands a pipeline can call, their requirements, and what the implementer decides. |
| [roadmap.md](roadmap.md) | What the old design had that is not built, and checks never run. |
| [evidence/](evidence/) | One gateway under load ([single-gateway-load.md](evidence/single-gateway-load.md)). Gate results G1-G5 (`g1-sqlite-vector.md` to `g5-ts-cosine.md`) the extension probes ([extension-probes.md](evidence/extension-probes.md)) and the edge point-of-sale market research on whether a balancer is needed ([edge-pos-market-research.md](evidence/edge-pos-market-research.md)). The spike code was removed in M1; each file says where it is still readable. |

## Not built

- Page metadata block and `docs/meta.toon` from the old tree: not built. Pages here carry no metadata block.
