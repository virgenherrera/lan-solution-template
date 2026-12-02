# Product scope

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

What this template is for, what it leaves out on purpose, and what earlier designs specified but never built. This page records scope decisions. It is not a claim about behavior: behavior lives in [overview.md](architecture/overview.md), each fact with its reproducing command.

## Intent

- A LAN-first template: one host runs a Nest API over HTTPS and native client apps (Tauri with one Angular single-page app inside) consume it. No Internet is needed at set-up or at run time.
- The desktop shell (Tauri) starts a sidecar that is a core runtime for first-party child processes; the gateway is the first child. The gateway also runs on its own as one self-contained binary.
- This is the direction accepted on 2026-12-02 in [ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md). The tree does not implement it yet: today the gateway still serves the Angular app as a PWA to a browser and to the desktop window ([overview.md](architecture/overview.md)).
- The project is a template that nobody consumes yet, so there is no backward compatibility and no obligation to keep any technology.
- One question drives the proof of concept: can Bun `build --compile`, Nx and the rest of the stack deliver that single binary with nothing to build before running the project? [ADR-001](architecture/adr/ADR-001-bun-compile-runtime.md) answers it with measured evidence.

## Out of scope

- Business applications, cloud deployment, multi-tenant setups and a default LLM.
- A PWA and any delivery of the app to a browser: not viable in this iteration because a browser must trust the server certificate; the evidence is cited in [ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md). Asking a user to trust a private CA in the operating system is out for the same reason.
- iOS, the app stores, and running extension code (an extension host): later work, not this proof of concept.
- Code-signing certificates, installers and release or deployment pipelines. They belong to delivery work after this proof of concept; see [roadmap.md](roadmap.md).
- Server-side rendering and prerendering with a server at run time: the web app is a static SPA.
- Unit and integration suites: the only tests are black-box E2E through the assembled app ([e2e-strategy.md](testing/e2e-strategy.md)).

## Specified earlier, never built

- Authentication and roles (public, employee, admin, a self-destructing dev-only admin) and a first-run admin setup. The old tree had design text only and no code. They are also absent from this tree.
- A per-device delivery and micro-frontend proposal (`docs/vision.md` in the old tree). It was never approved and is dropped.

## Source of these decisions

The pre-reset tree is the git tag `archive/pre-bun-reset`. The scope above comes from its SRS and requirements; nothing in this page was re-run against code, because none of it describes behavior.
