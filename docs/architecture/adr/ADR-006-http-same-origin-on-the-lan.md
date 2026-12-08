# ADR-006: Plain http and one origin on the LAN; the PWA is parked; the OS-trust path is dropped

- Status: accepted as direction; decisions 3 and 7 refined by [ADR-007](ADR-007-companion-apps-and-qr-pairing.md) on 2026-12-03 (human decision, 2026-12-02; it replaces the first text of this ADR, written the same day, which chose native clients with a pinned server key). The gateway transport part is built since T18 (2026-12-02: http by default, https only from configured files, no generated CA, no renewal, no redirect server); the desktop, Trust CA removal and sidecar parts are not built. Probes K1 to K3 below are not run.
- Date: 2026-12-02
- Relates to: ADR-002 (desktop CSP and sidecar) and ADR-004 (certificate lifecycle), which describe the tree as it is today and will be rewritten by the slices that implement this decision; evidence [p2-tauri-webview.md](../../evidence/p2-tauri-webview.md), [p4-sw-remotes.md](../../evidence/p4-sw-remotes.md), [p6-lan-devices.md](../../evidence/p6-lan-devices.md), [extension-probes.md](../../evidence/extension-probes.md), [i1-pinned-https.md](../../evidence/i1-pinned-https.md)

## Decision

1. **The gateway serves plain http on the LAN in this proof of concept.** The API and the Angular app come from one origin. The desktop window and any browser on the LAN load the app from that origin. Not verified: K1, K2, K3.
2. **Https is an option, not the default.** With a key and a certificate file configured, the gateway serves https; if they are configured and missing, it exits before listening. The gateway never creates them. The option exists for the day a certificate that browsers trust is available.
3. **The PWA is parked, not removed.** An installable, offline app needs a service worker, and a browser gives one only to a secure context. Over http on a LAN address that is not available. The cause is browser trust in the server certificate, not missing infrastructure (see [Evidence](#evidence)). It returns when decision 2 is used with a certificate that browsers trust.
4. **The OS-trust path for a private CA is dropped.** No client is asked to put a CA into a keychain, a trust list or a profile. The `Trust CA` tray item, `--check-ca`, the printed `trustCommandMacos`, the generated CA and leaf, their renewal and the CA rotation runbook are to be removed.
5. **Tauri is the desktop shell only.** Phones are companions: today a phone browser opens the http address in a tab; later they install the PWA. Tauri on mobile is not part of this template.
6. **The sidecar is a core runtime.** It starts and supervises child processes that are all first-party: the API gateway first, others later. Extensions never become children; a later first-party child (an extension host) runs them. This proof of concept builds only the slot: a second stub child declared without a change to the runtime code. Built 2026-12-02: a children registry (`apps/api-gateway/src/supervisor/child-registry.ts`), per-child restart accounting, and a stub `--service extension-host` that answers a ping.
7. **Exit condition.** Plain http is accepted for this proof of concept only, which has no authentication and no real data. Before either exists, encryption on the LAN must be decided again.

## What the tree has today

This ADR changed no code itself. Before slice T18 (2026-12-02) the tree did the following; slice T18 removed the files named here (they no longer exist; read them with `git show <commit before T18>:<path>`):

- serves https only, with a CA and a leaf that the supervisor creates and renews (`libs/tls/src/certs.ts`, `apps/api-gateway/src/command/supervise.command.ts`, `apps/api-gateway/src/supervisor/cert-renewal.scheduler.ts`), plus an http server that only redirects to https (`libs/tls/src/http-redirect.ts`);
- prints a trust command (`apps/api-gateway/src/command/cert.command.ts`) and has the trust path on the desktop (`trust_ca` in `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/src/ca_check.rs`);
- loads the desktop window from `https://<gateway host>:<httpsPort>/`;
- contains the PWA (`apps/web/ngsw-config.json`, `provideServiceWorker` in `apps/web/src/app/app.config.ts`), which stays.

[overview.md](../overview.md) keeps describing that behavior and stays correct until the code changes.

## Evidence

Measured in this repository, macOS arm64 host:

| Fact | Source |
|---|---|
| The infrastructure works: the real Angular service worker cached a runtime remote served by the compiled gateway and kept serving it with the gateway stopped. | [p4-sw-remotes.md](../../evidence/p4-sw-remotes.md), verdict |
| That run pinned the leaf key with a Chromium flag. The CA was not trusted by the OS, and whether Chromium registers the worker under an OS-trusted CA is not verified. | [p4-sw-remotes.md](../../evidence/p4-sw-remotes.md), TLS note |
| The desktop webview loaded the https origin and registered a service worker only after the owner trusted the CA by hand through the tray item. | [p2-tauri-webview.md](../../evidence/p2-tauri-webview.md), verdict |
| Without a trusted CA the desktop window stays on the splash with no visible error and no request reaches the server. | [p2-tauri-webview.md](../../evidence/p2-tauri-webview.md), observations |
| Android 15 emulator, Chrome 124: PASS only with the CA installed in the user trust list through a Settings flow. The system trust list route failed with `NET::ERR_CERT_AUTHORITY_INVALID`. | [p6-lan-devices.md](../../evidence/p6-lan-devices.md), verdict and trust routes |
| Physical iPhone, CA not installed: the phone reached the server, showed the untrusted-certificate warning, and the page stayed blank after Visit Website. This is the owner's manual observation; no command in the repository reproduces it. | [extension-probes.md](../../evidence/extension-probes.md), row P6 |
| The procedure that installs and trusts the CA on an iPhone was not run. | [p6-lan-devices.md](../../evidence/p6-lan-devices.md), step B |
| A plain Rust client completed https to the LAN address accepting exactly one public key, and refused a different key, no key and a replaced server. Client and server ran on the same machine. | [i1-pinned-https.md](../../evidence/i1-pinned-https.md) |

Not verified here (web platform rules and external research of 2026-12-01 and 2026-12-02; no command in the repository reproduces them):

- A browser treats https with a trusted certificate and localhost as secure contexts, and plain http on a LAN address as not secure.
- Public certificate authorities do not issue for private IP addresses or `.local` names.
- A publicly trusted certificate for a LAN server needs a domain the vendor controls, an issuance service and Internet at set-up and at each renewal.
- A private CA cannot be installed on iOS without manual steps by the user.
- The official Tauri http plugin has no option to pin a key or add a root; it only accepts every certificate or none.

## Why

- **Https with a browser-trusted certificate was required only to enable the PWA.** Every measured pass of the PWA path needed a manual trust step, and the one phone tried without it failed. The users of a LAN install are not expected to install certificates.
- **With http everything is one origin.** The app, the API and the extension bundles under `/plugins/` are loaded the way probes P1 and P2 already measured, without a client-side transport layer.
- **A browser is a client again.** A phone or a second computer needs nothing installed to open the app.
- **One later step unlocks both encryption and the PWA.** A certificate that browsers trust, used through decision 2, gives confidentiality and a secure context together.

## Alternatives rejected

- **Native clients that pin the server key (the first text of this ADR).** Probe I1 shows the pin itself works in plain Rust. It was rejected because it needs the app bundled inside each client, every request routed through the Rust side, and extension modules loaded through a custom protocol; the last two are not verified. It also does not serve a browser, so a later PWA would need a second way to deliver the app.
- **A publicly issued certificate per install, now.** It contradicts "free" and "no Internet" for this iteration. Not verified.
- **Signed tokens over http presented as protection.** A signature proves origin and integrity of a message; it does not hide the traffic, and a captured token can be replayed. Not adopted as a substitute for encryption.
- **gRPC instead of http.** It is encrypted with the same TLS and needs the same key decision.

## Consequences

- Anyone on the same wireless LAN can read and alter the traffic, including the extension bundles a client loads. Decision 7 bounds this.
- On a LAN address the browser withholds the APIs it reserves for secure contexts (the service worker among them). On the server machine, `127.0.0.1` is treated as secure. Not verified: K1 records what the page observes on both origins.
- The certificate lifecycle of ADR-004 (clamp, live renewal, CA warning, orphan key recovery, rotation runbook) has no user left and goes away with the CA.
- The E2E suite, which talks https with the generated CA today, moves to http.

## Not verified

- K1: a Tauri window on macOS loads `http://<LAN IP>:<port>` (App Transport Security blocks plain http by default; the local networking exception is not tried), and a phone browser on the LAN opens the same address.
- K2: a real Native Federation remote loads over http from the same origin in the Tauri window and in the phone browser.
- K3: nothing in the app besides the service worker depends on a secure context.
- Https from configured files (decision 2) with a publicly trusted certificate.
- Any platform other than macOS arm64.
