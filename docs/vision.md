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

This page is the root every other doc hangs from. Status is `proposed`: no user quote is on file for any line here, so nothing below is a decision. Lines marked "Proposal" are agent text. Lines with `src:` cite an existing doc. The human confirms or corrects the whole page.

## Central idea

Proposal: one fullstack solution (NestJS and Angular) on a LAN, reaching each kind of device in its own way:

- A desktop app, via Tauri.
- Mobile apps, via PWA. This is why the HTTPS certificates matter.
- Angular techniques such as code splitting and Module Federation, to deliver to each device the app it needs.
- A backend: a NestJS API gateway.

## Core parts

- **Desktop app.** Tauri v2 ships the Node SEA as a sidecar. src: [REQ-DESK-01](requirements/09-desktop-tauri.md).
- **Mobile apps.** The SRS covers a PWA over LAN TLS. src: [06 Web gateway, HTTPS, PWA](requirements/06-web-gateway-https-pwa.md). The link between the HTTPS certificates and the PWA is a proposal; the SRS rules are [REQ-TLS-04](requirements/06-web-gateway-https-pwa.md) (certificate reissue on IP or hostname change, trust setup on each OS) and [REQ-PWA-01 to REQ-PWA-03](requirements/06-web-gateway-https-pwa.md) (installable PWA, cache classes, access over LAN without public Internet).
- **Per-device delivery.** The SRS states only two parts: protected routes lazy-load (src: [REQ-WEB-03](requirements/08-web-angular.md)), and federation is prepared with no fictitious remotes (src: [REQ-WEB-04](requirements/08-web-angular.md)). Per-device delivery itself is not verified in the SRS. Proposal: code splitting and Module Federation serve this part.
- **Backend.** A NestJS API gateway. The HTTPS gateway is the only public HTTP entry point of the LAN. src: [01 Purpose and scope](requirements/01-purpose-and-scope.md).

## Supporting parts

Proposal: these two support the core parts and are not parts themselves.

- **sea-runtime.** One SEA per platform: the same file runs the supervisor and each service. src: [ADR-002](architecture/adr/ADR-002-single-sea-portability.md), [REQ-RUNTIME-01 and REQ-RUNTIME-03](requirements/09-desktop-tauri.md). The child registry is in [ADR-012](architecture/adr/ADR-012-sea-runtime-child-registry.md). More in [10 Node SEA distribution](requirements/10-node-sea-distribution.md). The installer holds one physical SEA, not a Node binary per service (src: REQ-RUNTIME-01). The all-in-one sidecar motive is not stated in a cited doc: not verified.
- **sea-build.** The `compile-sea` command bundles the entrypoints into that single SEA. src: [REQ-SEA-01](requirements/10-node-sea-distribution.md). Built in POC-1c. src: [POC-1c SEA build](backlog/poc-1c-sea-build.md).

## Test for any doc

Proposal: every doc answers one question. Which part of the central idea requires it? If no part does, the doc is a candidate for deletion. Only the human decides.
