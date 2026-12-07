# Product scope

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

What this repository is for, what it leaves out on purpose, and what earlier designs specified but never built. This page records scope decisions. It is not a claim about behavior: behavior lives in [overview.md](architecture/overview.md), each fact with its reproducing command.

## Intent

- A LAN-first reference: one host serves one Angular single-page app and a Nest API from one origin, over plain http in this proof of concept. A desktop window (Tauri) and any browser on the LAN open it. No Internet is needed at set-up or at run time.
- The desktop shell (Tauri) starts a sidecar that is a core runtime for first-party child processes; the gateway is the first child. The gateway also runs on its own as one self-contained binary.
- This is the direction accepted on 2026-12-02 in [ADR-006](architecture/adr/ADR-006-http-same-origin-on-the-lan.md). The gateway implements its transport part: plain http by default, https only from configured files, no generated CA; the desktop window follows that scheme and has no Trust CA item. The sidecar as a core runtime is not built yet ([overview.md](architecture/overview.md)).
- The project is a reference that nobody consumes yet, so there is no backward compatibility and no obligation to keep any technology.
- One question drives the proof of concept: can Bun `build --compile`, Nx and the rest of the stack deliver that single binary with nothing to build before running the project? [ADR-001](architecture/adr/ADR-001-bun-compile-runtime.md) answers it with measured evidence. The sidecar stays that one binary, and the UI is zoneless with signals: [ADR-008](architecture/adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md).

## Out of scope

- Business applications, cloud deployment, multi-tenant setups and a default LLM.
- A database server. SQLite is the only engine. PostgreSQL worked with an earlier version of this stack (measured then: [g4-pg-crypto.md](evidence/g4-pg-crypto.md), `pgvector` top-k, 9 of 9 gateway tests on `pgvector/pgvector:pg17`; not re-run since the removal) and is out of scope by the owner's decision: a database server is overhead for thin terminals (small, low-resource LAN PCs); overhead: not measured in this repository (no RAM, CPU or disk numbers for a PostgreSQL server against the SQLite file). It was removed from the tree on 2026-12-03; to bring it back, read commit `436bd44` (`git show 436bd44:<path>`).
- An installable, offline PWA: not required (clients are companions of the LAN server, [ADR-007](architecture/adr/ADR-007-companion-apps-and-qr-pairing.md)); parked until a certificate that browsers trust exists; the evidence is cited in [ADR-006](architecture/adr/ADR-006-http-same-origin-on-the-lan.md). The PWA code stays. Asking a user to trust a private CA in the operating system is out.
- Encryption on the LAN: plain http is accepted only while there is no authentication and no real data (ADR-006, decision 7).
- Tauri on mobile, the app stores, and running extension code (an extension host): later work, not this proof of concept.
- Code-signing certificates, installers and release or deployment pipelines. They belong to delivery work after this proof of concept; see [roadmap.md](roadmap.md).
- Server-side rendering and prerendering with a server at run time: the web app is a static SPA.
- Unit and integration suites: the only tests are black-box E2E through the assembled app ([e2e-strategy.md](testing/e2e-strategy.md)).

## Specified earlier, never built

- Authentication and roles (public, employee, admin, a self-destructing dev-only admin) and a first-run admin setup. The old tree had design text only and no code. They are also absent from this tree.
- A per-device delivery and micro-frontend proposal (`docs/vision.md` in the old tree). It was never approved and is dropped.

## Source of these decisions

The pre-reset tree is the git tag `archive/pre-bun-reset`. The scope above comes from its SRS and requirements; nothing in this page was re-run against code, because none of it describes behavior.
