<!-- toon-meta
fmt: TOON
doc: docs/vision.md
title: Vision
type: architecture
summary: Central idea of the solution, its core parts, supporting decisions and the test every doc must pass.
ids[0]:
related[8]: docs/requirements/01-purpose-and-scope.md,docs/requirements/06-web-gateway-https-pwa.md,docs/requirements/08-web-angular.md,docs/requirements/09-desktop-tauri.md,docs/requirements/10-node-sea-distribution.md,docs/architecture/adr/ADR-002-single-sea-portability.md,docs/architecture/adr/ADR-012-sea-runtime-child-registry.md,docs/backlog/poc-1c-sea-build.md
status: proposed
updated: 2026-11-10
-->

# Vision

[Home](../README.md) | [Requirements](requirements/README.md) | [Architecture](architecture/overview.md) | [Roadmap](roadmap/PROPOSAL.md)

This page is the root every other doc hangs from. The central idea comes from the human, quoted verbatim. Status is `proposed` until the human confirms it.

## Central idea

> "proponer una solucion fullstack (nest/Angular) en una solucion LAN via - desktop app (via tauri) - mobile apps via PWA (por eso lo de los certificados https)(y trucos de angular como codesplit y module federation entregar la app que requira cada device) - backend (apigateway nestjs)"

In short: one fullstack solution (NestJS and Angular) that runs on a LAN and reaches each kind of device in its own way.

## Core parts

- **Desktop app.** Tauri v2 ships the Node SEA as a sidecar ([REQ-DESK-01](requirements/09-desktop-tauri.md)). See [09 Desktop Tauri](requirements/09-desktop-tauri.md).
- **Mobile apps.** Delivered as a PWA. The human ties the HTTPS certificates to the PWA. The LAN TLS rules are in [06 Web gateway, HTTPS, PWA](requirements/06-web-gateway-https-pwa.md).
- **Per-device delivery.** The human wants code splitting and Module Federation to give each device the app it needs. The SRS states only two parts: protected routes lazy-load ([REQ-WEB-03](requirements/08-web-angular.md)), and federation is prepared with no fictitious remotes ([REQ-WEB-04](requirements/08-web-angular.md)). Per-device delivery itself is not verified in the SRS. See [08 Web Angular](requirements/08-web-angular.md).
- **Backend.** A NestJS API gateway, the only public HTTP entry point of the LAN ([06](requirements/06-web-gateway-https-pwa.md)). See [01 Purpose and scope](requirements/01-purpose-and-scope.md).

## Supporting decisions

These two decisions come from the human. They support the core parts and are not parts themselves.

- **sea-runtime.** One SEA per platform: the same file runs the supervisor and each service ([ADR-002](architecture/adr/ADR-002-single-sea-portability.md)). Human reason: "orquestando child processes para no tener que embeber mas de 1 binario de nodejs por microservicio y lograr bundlear un all-in-one sidecar". Links: [ADR-002](architecture/adr/ADR-002-single-sea-portability.md), [ADR-012](architecture/adr/ADR-012-sea-runtime-child-registry.md), [10 Node SEA distribution](requirements/10-node-sea-distribution.md).
- **sea-build.** The `compile-sea` build bundles the Nest entrypoints into that single SEA ([REQ-SEA-01](requirements/10-node-sea-distribution.md)). Delivered in POC-1c. Links: [POC-1c SEA build](backlog/poc-1c-sea-build.md), [10 Node SEA distribution](requirements/10-node-sea-distribution.md).

## Test for any doc

Every doc must answer one question: which part of the central idea requires it? If no part does, the doc is a candidate for deletion. Only the human decides.
