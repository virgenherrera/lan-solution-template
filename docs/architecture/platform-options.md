# Platform options: desktop and mobile as one project or two

[Home](../../README.md) | [Docs](../README.md) | [Diagrams](diagrams.md) | [Reference](../reference/README.md)

Documentation only. Nothing here is built or decided. Each option is "possible" and each statement carries the test, evidence file or "not verified" that backs it. Targets named by the owner (2026-12-05): Windows, Linux, macOS, Android, iOS; the owner suspects the desktop and mobile code should be separate.

## What the repository proves today

| Fact                                                                                                                                                     | Backing                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| The gateway serves one Angular app and the API from one origin over plain http; a Tauri window and a browser load it                                     | [k1](../evidence/k1-http-lan.md); test `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` (macOS arm64 only) |
| A physical Android phone (Galaxy A35, Chrome 134) opens the LAN address, runs same-origin fetch and dynamic import, and loads a Native Federation remote | [k1](../evidence/k1-http-lan.md), [k2](../evidence/k2-native-federation.md)                                  |
| An iPhone opens a plain http LAN page and completes pairing (Q1 page only)                                                                               | [q1](../evidence/q1-qr-pairing.md)                                                                           |
| The only native client code in the tree is the Rust desktop host and Rust spikes; there is no native Android or iOS app code                             | `ls apps` shows `api-gateway`, `desktop`, `web`                                                              |
| Secure-context APIs (service worker, `crypto.subtle`) are absent on plain http, so a companion needs none of them                                        | [reference L1](../reference/README.md)                                                                       |
| A native client can pin one server key (plain Rust, one Mac)                                                                                             | [i1](../evidence/i1-pinned-https.md)                                                                         |

## What is not verified

- Windows or Linux as desktop host or client (WebView2, WebKitGTK, firewall, Avahi): reference N1.
- A native mobile shell (Tauri mobile, a WebView wrapper or a native app) for Android or iOS: nothing was run, no spike exists. Not verified.
- Build and signing for Android or iOS: not verified.
- Discovery from a phone: reference N2.

## Option A: one project (one Nx workspace)

```mermaid
flowchart TD
  ws[one Nx workspace]
  ws --> gw[api-gateway]
  ws --> web[web: Angular, same app for every client]
  ws --> desk[desktop: Tauri host]
  ws --> mob[mobile shell: not built]
  ws --> libs[libs: config, tls]
```

- Possible because the web app is already shared: a browser, the Tauri window and the phones all load the same origin (K1, K2).
- Shares the config contract and one migrations generator; one version of the pipeline gates.
- Cost to verify: the workspace would hold the Rust desktop toolchain and a mobile toolchain together; the effect on `pnpm run test:types` time and on the pre-push hook is not measured.

## Option B: two projects (desktop+gateway, mobile)

```mermaid
flowchart LR
  subgraph repo 1
    gw2[api-gateway] --- web2[web] --- desk2[desktop]
  end
  subgraph repo 2
    mob2[mobile companion: not built]
  end
  mob2 -->|http, pairing token| gw2
```

- Possible because the mobile side only needs the server contract: http on the LAN plus a per-device token ([ADR-007](adr/ADR-007-companion-apps-and-qr-pairing.md)). Q1 proved that contract with a page on Android and iPhone.
- The shared surface would be that contract (routes, pairing payload, token format), which is not designed yet (ADR-007 decision 3).
- Cost to verify: keeping two repositories in step; no measurement exists.

## Option C: one project, mobile as the web app only (what the tests already cover)

- Phones use the browser against the gateway; no mobile code at all. Backed by K1, K2, Q1 on real devices. Limits: no mDNS from a browser (reference L4), no pinned key, no offline.

## How to turn a "not verified" into evidence

Each is a future spike, not run: (1) build the desktop host and run `desktop-e2e` on Windows and Linux; (2) a minimal mobile WebView shell opening the gateway address on Android and on iOS, with a pass criterion written before running; (3) a mobile client pairing through Q1's contract. A spike goes in `tools/spikes/<name>/` with an evidence file, per [engineering-rules.md](../engineering-rules.md).
