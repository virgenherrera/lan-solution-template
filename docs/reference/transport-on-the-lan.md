# Transport on the LAN

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** What can a browser, a phone and a desktop window do against a gateway reached by its LAN IP over plain http, and what changes with https?

**Answer.** Plain http: pages, `fetch`, dynamic `import()` and a real Native Federation remote work. Secure-context APIs, including the service worker, are absent, so a PWA does not work. https with a private CA needed a manual trust step in every measured pass. Direction: [ADR-006](../architecture/adr/ADR-006-http-same-origin-on-the-lan.md), [ADR-007](../architecture/adr/ADR-007-companion-apps-and-qr-pairing.md).

## Minimal code

The gateway serves http unless a `tls` block names files; missing files exit 70 before listening:

[`apps/api-gateway/src/command/gateway.command.ts` L39-L56](../../apps/api-gateway/src/command/gateway.command.ts#L39-L56)

```ts
  private async boot(): Promise<void> {
    const config = loadConfig();
    const tls =
      config.tls === undefined
        ? undefined
        : loadTlsFiles(baseDir(), config.tls);
    const probe = await NestFactory.createApplicationContext(
      BootModule.forConfig(config),
      { logger: false },
    );
    const verified = await probe.get(DbChildService).openVerified();
    await probe.close();
    const app = await NestFactory.create(
      RootModule.register(config, verified),
      tls === undefined
        ? {}
        : { httpsOptions: { key: tls.key, cert: tls.cert } },
    );
```

What the K1 page asks the browser (reported back to the server):

[`tools/spikes/k1-http-lan/server.ts` L25-L34](../../tools/spikes/k1-http-lan/server.ts#L25-L34)

```ts
const report = {
  run,
  fetchOk,
  importOk,
  isSecureContext,
  hasSubtle: !!(crypto && crypto.subtle),
  hasRandomUUID: typeof crypto.randomUUID === 'function',
  hasServiceWorker: 'serviceWorker' in navigator,
  origin: location.origin,
};
```

The only secure-context dependency of the app, parked:

[`apps/web/src/app/app.config.ts` L9-L12](../../apps/web/src/app/app.config.ts#L9-L12)

```ts
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| Plain http page, fetch and import over the LAN IP | report arrived from `192.168.1.14`, `fetchOk` and `importOk` true | Galaxy A35 (SM-A356E), Android 16, Chrome 134 | [k1-http-lan.md](../evidence/k1-http-lan.md) |
| Secure-context APIs on the LAN IP origin | `isSecureContext`, `crypto.subtle`, `crypto.randomUUID`, `navigator.serviceWorker`: false or absent; true on `127.0.0.1` | Tauri window on Darwin 27.2.0 arm64 | [k1-http-lan.md](../evidence/k1-http-lan.md) |
| iPhone over plain http | paired and authorized, Q1 page | iPhone, iOS 18_7, Brave (WebKit), `192.168.1.10` | [q1-qr-pairing.md](../evidence/q1-qr-pairing.md) |
| Native Federation remote over plain http | remote loaded; `hasServiceWorker` false | Mac: Playwright Chromium 159, WebKit 27.2; physical Galaxy A35 | [k2-native-federation.md](../evidence/k2-native-federation.md) |
| Tauri window on the LAN IP, default `Info.plist` | report arrived, no ATS key needed on this machine | macOS arm64, Darwin 27.2.0 | [k1-http-lan.md](../evidence/k1-http-lan.md) |
| https plus a configured key and certificate | served on `net.port`; untrusted client and plain http refused | macOS arm64 | [gateway.e2e.test.ts L370-L398](../../tests/api-gateway/src/gateway.e2e.test.ts#L370-L398) |
| Rust client pinning one server public key | 8 of 8 rows, wrong pin and replaced server refused | one Mac, LAN IP `192.168.1.9` | [i1-pinned-https.md](../evidence/i1-pinned-https.md), [main.rs L26-L43](../../tools/spikes/i1-pinned-https/client/src/main.rs#L26-L43) |

## Limits

- No service worker, no installable PWA on plain http. The web rule behind it is not reproduced by a command here ([ADR-006](../architecture/adr/ADR-006-http-same-origin-on-the-lan.md), "Not verified"); the measured part is the absent APIs above.
- Private-CA https, Android 15 emulator, Chrome 124: PASS only with the CA in the user trust list; the system-store route failed with `NET::ERR_CERT_AUTHORITY_INVALID` ([p6-lan-devices.md](../evidence/p6-lan-devices.md)).
- Private-CA https, physical iPhone, CA not installed: untrusted-certificate warning, page blank after Visit Website. Owner's manual observation; no command reproduces it ([extension-probes.md](../evidence/extension-probes.md), row P6).
- The PWA, the service-worker cache of runtime remotes (P4) and the desktop webview (P2) passed only with a leaf-key pin or a hand-trusted CA ([p4-sw-remotes.md](../evidence/p4-sw-remotes.md), [p2-tauri-webview.md](../evidence/p2-tauri-webview.md)).
- Plain http is accepted for the proof of concept only; traffic is readable on the LAN (ADR-006 decision 7).

## Not verified

K1 page and K2 remote on an iPhone; Windows and Linux webviews; a second computer; behavior after an IP change; the macOS Local Network prompt on a fresh machine; a trusted private CA on a real iPhone (procedure not run); a publicly trusted certificate for a LAN server; any encryption inside a companion app.
