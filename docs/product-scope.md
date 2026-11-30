# Product scope

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

What this template is for, what it leaves out on purpose, and what earlier designs specified but never built. This page records scope decisions. It is not a claim about behavior: behavior lives in [overview.md](architecture/overview.md), each fact with its reproducing command.

## Intent

- A LAN-first template: one host serves one Angular single-page app (a PWA) and a Nest API over HTTPS. No Internet is needed at run time.
- The desktop shell (Tauri) starts the gateway as a sidecar and shows the app. The gateway also runs on its own as one self-contained binary.
- The project is a template that nobody consumes yet, so there is no backward compatibility and no obligation to keep any technology.
- One question drives the proof of concept: can Bun `build --compile`, Nx and the rest of the stack deliver that single binary with nothing to build before running the project? [ADR-001](architecture/adr/ADR-001-bun-compile-runtime.md) answers it with measured evidence.

## Out of scope

- Business applications, cloud deployment, multi-tenant setups and a default LLM.
- Code-signing certificates, installers and release or deployment pipelines. They belong to delivery work after this proof of concept; see [roadmap.md](roadmap.md).
- Server-side rendering and prerendering with a server at run time: the web app is a static SPA.
- Unit and integration suites: the only tests are black-box E2E through the assembled app ([e2e-strategy.md](testing/e2e-strategy.md)).

## Specified earlier, never built

- Authentication and roles (public, employee, admin, a self-destructing dev-only admin) and a first-run admin setup. The old tree had design text only and no code. They are also absent from this tree.
- A per-device delivery and micro-frontend proposal (`docs/vision.md` in the old tree). It was never approved and is dropped.

## Source of these decisions

The pre-reset tree is the git tag `archive/pre-bun-reset`. The scope above comes from its SRS and requirements; nothing in this page was re-run against code, because none of it describes behavior.
