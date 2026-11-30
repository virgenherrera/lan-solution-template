# Documentation index

[Home](../README.md)

Every doc states a fact only when a command or test in this repository reproduces it. Anything unmeasured is written "not verified". Anything planned is written "not built".

## Reading order

1. [../README.md](../README.md): quick start and configuration.
2. [architecture/overview.md](architecture/overview.md): what exists today, each fact with its reproducing command.
3. [architecture/adr/ADR-001-bun-compile-runtime.md](architecture/adr/ADR-001-bun-compile-runtime.md): why Bun `build --compile`, and the build rules.
4. [architecture/adr/ADR-002-desktop-csp-and-sidecar.md](architecture/adr/ADR-002-desktop-csp-and-sidecar.md): desktop CSP, sidecar slot and host contract.
5. [testing/e2e-strategy.md](testing/e2e-strategy.md): how the black-box suite works and how to add a test.
6. [roadmap.md](roadmap.md): what the old design had that this tree does not have yet.

## Index

| Doc | Content |
|---|---|
| [../README.md](../README.md) | Commands and the config file contract. |
| [../AGENTS.md](../AGENTS.md) | Rules for agents and contributors: tooling whitelist, test policy, branch and commit rules. |
| [../FINDINGS.md](../FINDINGS.md) | Knowledge harvested from the pre-reset tree, each item tagged verified, documented, not verified or contradicted. |
| [architecture/overview.md](architecture/overview.md) | Projects, Nx targets, request routing, config contract, base dir rule, compile pipeline. |
| [architecture/adr/ADR-001-bun-compile-runtime.md](architecture/adr/ADR-001-bun-compile-runtime.md) | Runtime decision, vector search decision, build rules R1-R8, not verified list. |
| [architecture/adr/ADR-002-desktop-csp-and-sidecar.md](architecture/adr/ADR-002-desktop-csp-and-sidecar.md) | Desktop CSP, sidecar slot, host exit codes and what is verified. |
| [testing/e2e-strategy.md](testing/e2e-strategy.md) | E2E rules, the current 48 SQLite tests and 9 pg tests, how to add one, how to run. |
| [roadmap.md](roadmap.md) | Table of features described in FINDINGS.md that are not built. |
| [../tools/spikes/](../tools/spikes/) | Throwaway gate spikes G1-G5; each directory has a `RESULT.md` with measured evidence. |

## Not built

- Page metadata block and `docs/meta.toon` from the old tree: not built. Pages here carry no metadata block.
