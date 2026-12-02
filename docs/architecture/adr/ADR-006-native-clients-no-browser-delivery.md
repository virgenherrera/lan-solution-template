# ADR-006: No PWA and no browser delivery in this iteration; native clients pin the server key

- Status: accepted as direction (human decision, 2026-12-02). Nothing in this ADR is built. The replacement transport is not verified; probes I1 to I4 below decide it.
- Date: 2026-12-02
- Relates to: ADR-002 (desktop CSP and sidecar) and ADR-004 (certificate lifecycle), which describe the tree as it is today and will be rewritten by the slices that implement this decision; evidence [p2-tauri-webview.md](../../evidence/p2-tauri-webview.md), [p4-sw-remotes.md](../../evidence/p4-sw-remotes.md), [p6-lan-devices.md](../../evidence/p6-lan-devices.md), [extension-probes.md](../../evidence/extension-probes.md)

## Decision

1. **The PWA and the delivery of the app to a browser are not viable in this iteration.** "This iteration" means: free of charge for the owner of the LAN, and no Internet at set-up or at run time. The cause is browser trust in the server certificate, not missing infrastructure (see [Evidence](#evidence)). The item may return in a later iteration that accepts a publicly issued certificate.
2. **The OS-trust path for the private CA is abandoned.** No client is asked to put a CA into a keychain, a trust list or a profile. This covers the `Trust CA` tray item, `--check-ca`, the printed `trustCommandMacos` and the CA rotation runbook as a client procedure.
3. **Clients are native apps: Tauri with the Angular app inside the bundle.** They only consume the server. The requests leave through the Rust side of the app, which accepts exactly one server public key, received when the device is paired. The Angular app reaches that client through one replacement of the `HttpClient` backend. Not verified: I1, I2, I3, I4.
4. **The transport stays TLS with a key the server owner generates for free.** The goal is that traffic on the wireless LAN cannot be read. The pin replaces the certificate chain and the host name check, so a CA plus leaf pair, the SAN set and periodic renewal are no longer required by a client. Not verified: I1.
5. **The gateway consumes credentials and never creates them.** Credentials present: it serves https. Credentials missing: it exits before listening. One provisioning command creates them only when they are absent, because a new key locks out every paired device.
6. **The sidecar is a core runtime.** It starts and supervises child processes that are all first-party: the API gateway first, others later. Extensions never become children; a later first-party child (an extension host) runs them. This proof of concept builds only the slot: a second stub child declared without a change to the runtime code.

## What the tree has today

This ADR changes no code. Until the removal slices land, the tree still contains:

- The PWA: `apps/web/ngsw-config.json`, `provideServiceWorker` in `apps/web/src/app/app.config.ts`, the manifest link in `apps/web/src/index.html`, and the `ALWAYS_REVALIDATE` entries in `apps/api-gateway/src/serve-blob/serve-blob.provider.ts`.
- Browser delivery of the app shell: `EmbeddedAssetSource` and the navigation fallback to `/index.html` in `apps/api-gateway/src/serve-blob/`. `DiskAssetSource` serves `/plugins/` from the same controller and is a separate asset source.
- Certificate creation inside the gateway: `--generate-certs` (`apps/api-gateway/src/command/cert.command.ts`) and `ensureCerts` (`libs/tls/src/certs.ts`).
- The trust path on the desktop: `trust_ca` in `apps/desktop/src-tauri/src/lib.rs` and `apps/desktop/src-tauri/src/ca_check.rs`. The desktop window loads the app from `https://<gateway host>:<httpsPort>/`.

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

Not verified here (web platform rules and external research of 2026-12-01, no command in the repository reproduces them):

- A service worker needs a secure context, which a browser grants only to https with a trusted certificate or to localhost.
- Public certificate authorities do not issue for private IP addresses or `.local` names.
- A publicly trusted certificate for a LAN server needs a domain the vendor controls, an issuance service and Internet at set-up and at each renewal.
- A private CA cannot be installed on iOS without manual steps by the user.

## Why

- **The requirement changed.** Https with a certificate a browser trusts was required only to enable the PWA. The remaining requirement is confidentiality on the wireless LAN, which a self-generated key gives when the client knows which key to expect.
- **Every measured pass needed a manual trust step, and the one phone tried without it failed.** The users of a LAN install are not expected to install certificates.
- **A native client can hold the trust decision itself.** It does not depend on the trust store of the operating system or on a certificate authority.

## Alternatives rejected

- **A publicly issued certificate per install.** It contradicts "free" and "no Internet" for this iteration. Not verified.
- **Plain http with signed tokens.** A signature proves origin and integrity; it does not hide the traffic, and a captured token can be replayed.
- **gRPC instead of http.** It is encrypted with the same TLS and needs the same key decision; the webview does not speak it. gRPC inside the compiled binary is not verified.

## Consequences

- A second computer or a phone on the LAN needs the app installed; a browser is not a client.
- On mobile, every module ships inside the app and is switched by what the server grants. Loading code at run time on mobile is out of this proof of concept, and so are iOS and the app stores.
- The server key becomes the identity of the install. Losing or replacing it means pairing every device again.
- Serving extension bundles from `/plugins/` to native clients stays until probe I3 decides how a native client loads them.

## Not verified

- I1, in part: a plain Rust client (reqwest with a rustls custom verifier) did complete https to the LAN address accepting exactly one public key and refused a different key, no key and a replaced server ([i1-pinned-https.md](../../evidence/i1-pinned-https.md), macOS arm64, client and server on the same machine). Not verified: the same code inside a Tauri command, a second device, WebSocket.
- I2: one replacement of the Angular `HttpClient` backend covers signal-based resources and large bodies.
- I3: a federated Angular module loads in the webview through a custom protocol that the Rust side serves with the pinned client.
- I4: the Tauri app builds for Android and connects from the emulator.
- Any platform other than macOS arm64.
