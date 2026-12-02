# P3 server-resolved manifest per surface and pairing token: evidence

Question: can the server resolve one extension manifest per surface and grant, with a pairing token as the only authority, and enforce the same intersection on module URLs?

Scope: spike in `tools/spikes/p3-surface-manifest/`. HTTP only, no browser, no TLS, no product code (`apps/` untouched). Everything not listed below is "not verified".

## Environment (measured)

- `bun --version`: `1.4.5` (`/opt/homebrew/bin/bun`)
- `node --version`: `v26.13.0` (`/Users/hugovirgen/.nvm/versions/node/v26.13.0/bin/node`)
- OS: Darwin 27.2.0 (from session environment). CPU arch: not verified.
- Dependencies: none. Node and Bun built-ins only (`node:crypto`, `node:net`, `node:fs/promises`, `node:os`, `node:path`, `Bun.serve`, `Bun.file`).

## Files and sha256 (measured)

```
8adf120b5e20abc6e376540fd7bc5f5b5372ba192b37a152cd2d93604a499ef9  matrix.ts
71b561dac2f97706c6f5dd984c464c601c7cf680c32a3a42c796345f80cb708c  model.ts
c80b0c055a1f6a1c64ee960c6a3d8d1798761f55a8fdf71a966dd92b047cdad3  server.ts
3f0a861b10fddbc87e630b4b64991cf430c9607245c473b03d84d4438fdff8ef  tokens.ts
```

Fixtures (6 generic extensions, each `plugins/<id>/1.0.0/remoteEntry.js`, one `export const marker` line): `ui-all-surfaces`, `ui-mobile-only`, `ui-desktop-apps-only`, `admin-server-panel`, `server-backend-probe`, `flag-gated-panel`.

## Commands and results

1. `bun tools/spikes/p3-surface-manifest/matrix.ts` (repo root): exit `0`, stdout ends `P3 MATRIX rows=53 pass=53 fail=0 verdict=PASS`, stderr 0 bytes. Printed matrix: section "Printed matrix" below.
2. Typecheck of the spike files with a scratch tsconfig (in `mktemp -d`) that extends `tools/spikes/tsconfig.json` and includes `tools/spikes/p3-surface-manifest/*.ts`: `tools/spikes/node_modules/.bin/tsc --noEmit -p <scratch>/tsconfig.json` → exit `0`. The repo's `test:types` gate was not run.
3. Domain-word check (the forbidden-term list is in the local task brief): no match in tools/spikes/p3-surface-manifest.
4. Comment check: no `//` or `/* */` comment in the spike `.ts` files (the only `//` match is the `http://` URL in the matrix).
5. First matrix run (before fixes) had one FAIL, row `6d`: the harness sent `/plugins/<id>/1.0.0/..` through `fetch`, which normalizes the path client-side, so the server answered 404 and the check expected 400. Fixed by sending the raw request over `node:net`. No server change followed from it.

## Design under test (what the code does)

- Surfaces: `server-desktop`, `client-desktop`, `pwa-desktop`, `web-desktop`, `pwa-mobile`, `web-mobile`. Form factor is derived from the grant surface: `pwa-mobile` and `web-mobile` are `small`, the other four are `large`.
- Roles: `viewer` < `operator` < `admin`.
- Intersection (`model.ts`, `permits`): surface in `targets`, and form factor in `formFactors`, and `role >= minRole`, and `when` flag enabled (if set), and (`kind == 'ui'` or surface is `server-desktop`).
- Pairing: `POST /pair` with header `x-admin-secret` (compared with `timingSafeEqual`), body `{deviceId, surface, role, ttlSeconds?}`. Returns `201 {token, grant}`. Token = `base64url(claims).base64url(HMAC-SHA256(claims))`, claims `{deviceId, surface, role, exp}`.
- Authority: a request is authorized only by the bearer token (HMAC valid, not expired, and the in-memory grant for `deviceId` matches surface, role and expiry exactly). The client `surface` hint (`?surface=` or `x-surface`) is not read.
- `GET /manifest`: flat map `name -> "./plugins/<id>/<version>/remoteEntry.js"`. Response header `x-p3-effective-surface` echoes the grant surface.
- `GET /plugins/<id>/<version>/<file>`: order is 401 (no or invalid token), 400 (path segment fails the raw check or the strict regex), 404 (unknown id, version, or file not in `exposes`), 403 (not in the intersection), 404 (file missing), else 200.
- Flags: file named by `P3_FLAGS_FILE`, re-read on every request. `POST /admin/flags` (token with role `admin`) rewrites that file. Editing the file by hand is also re-read (matrix `7g`).

## Printed matrix

Result of run 2 (the final code). Columns: ID, CHECK, EXPECTED, OBSERVED, RESULT. Every expected list is sorted and every observed list is sorted.

```
ID                 CHECK                                                                       EXPECTED                                                                         OBSERVED                                                                         RESULT
-----------------  --------------------------------------------------------------------------  -------------------------------------------------------------------------------  -------------------------------------------------------------------------------  ------
1.server-desktop   server-desktop operator manifest                                            server-backend-probe, ui-all-surfaces, ui-desktop-apps-only                      server-backend-probe, ui-all-surfaces, ui-desktop-apps-only                      PASS
1.client-desktop   client-desktop operator manifest                                            ui-all-surfaces, ui-desktop-apps-only                                            ui-all-surfaces, ui-desktop-apps-only                                            PASS
1.pwa-desktop      pwa-desktop operator manifest                                               ui-all-surfaces                                                                  ui-all-surfaces                                                                  PASS
1.web-desktop      web-desktop operator manifest                                               ui-all-surfaces                                                                  ui-all-surfaces                                                                  PASS
1.pwa-mobile       pwa-mobile operator manifest                                                ui-all-surfaces, ui-mobile-only                                                  ui-all-surfaces, ui-mobile-only                                                  PASS
1.web-mobile       web-mobile operator manifest                                                ui-all-surfaces, ui-mobile-only                                                  ui-all-surfaces, ui-mobile-only                                                  PASS
1.x1               server-desktop admin adds admin-only panel                                  admin-server-panel, server-backend-probe, ui-all-surfaces, ui-desktop-apps-only  admin-server-panel, server-backend-probe, ui-all-surfaces, ui-desktop-apps-only  PASS
1.x2               server-desktop viewer does not get admin panel                              server-backend-probe, ui-all-surfaces, ui-desktop-apps-only                      server-backend-probe, ui-all-surfaces, ui-desktop-apps-only                      PASS
1.x3               web-desktop admin still excludes disabled flag and mobile-only              ui-all-surfaces                                                                  ui-all-surfaces                                                                  PASS
2a                 pwa-mobile token with ?surface=server-desktop keeps pwa-mobile list         ui-all-surfaces, ui-mobile-only                                                  ui-all-surfaces, ui-mobile-only                                                  PASS
2b                 pwa-mobile token with x-surface: server-desktop keeps pwa-mobile list       ui-all-surfaces, ui-mobile-only                                                  ui-all-surfaces, ui-mobile-only                                                  PASS
2c                 effective surface header is the grant surface                               200                                                                              200                                                                              PASS
3a                 tampered signature gets 401                                                 401                                                                              401                                                                              PASS
3b                 payload re-encoded to admin/server-desktop with old signature gets 401      401                                                                              401                                                                              PASS
3c                 expiring token is accepted before expiry                                    200                                                                              200                                                                              PASS
3d                 expired token gets 401                                                      401                                                                              401                                                                              PASS
4a                 no token on /manifest gets 401                                              401                                                                              401                                                                              PASS
4b                 no token on /plugins gets 401                                               401                                                                              401                                                                              PASS
4c                 garbage bearer on /manifest gets 401                                        401                                                                              401                                                                              PASS
4d                 no token on server module gets 401                                          401                                                                              401                                                                              PASS
5a                 server-kind module on server-desktop operator token gets 200 (control)      200                                                                              200                                                                              PASS
5b                 server-kind module on pwa-mobile token gets 403                             403                                                                              403                                                                              PASS
5c                 server-kind module on pwa-desktop token gets 403                            403                                                                              403                                                                              PASS
5d                 server-kind module on client-desktop token gets 403                         403                                                                              403                                                                              PASS
5e                 admin-only panel on server-desktop admin token gets 200 (control)           200                                                                              200                                                                              PASS
5f                 admin-only panel on server-desktop operator token gets 403                  403                                                                              403                                                                              PASS
5g                 admin-only panel on web-desktop admin token gets 403                        403                                                                              403                                                                              PASS
5h                 desktop-apps-only module on pwa-mobile token gets 403                       403                                                                              403                                                                              PASS
5i                 file not listed in exposes gets 404                                         404                                                                              404                                                                              PASS
6a                 encoded slash traversal rejected with 400                                   400                                                                              400                                                                              PASS
6b                 percent-encoded dot traversal rejected with 400                             400                                                                              400                                                                              PASS
6c                 raw ../ traversal is not 200 and leaks no server source                     not 200, no source                                                               HTTP 404                                                                         PASS
6d                 raw bare ".." file segment is not 200 and leaks no server source            not 200, no source                                                               HTTP 404                                                                         PASS
7a                 disabled flag: gated module on web-desktop operator token gets 403          403                                                                              403                                                                              PASS
7b.server-desktop  flag off: server-desktop operator list without gated                        server-backend-probe, ui-all-surfaces, ui-desktop-apps-only                      server-backend-probe, ui-all-surfaces, ui-desktop-apps-only                      PASS
7b.client-desktop  flag off: client-desktop operator list without gated                        ui-all-surfaces, ui-desktop-apps-only                                            ui-all-surfaces, ui-desktop-apps-only                                            PASS
7b.pwa-desktop     flag off: pwa-desktop operator list without gated                           ui-all-surfaces                                                                  ui-all-surfaces                                                                  PASS
7b.web-desktop     flag off: web-desktop operator list without gated                           ui-all-surfaces                                                                  ui-all-surfaces                                                                  PASS
7b.pwa-mobile      flag off: pwa-mobile operator list without gated                            ui-all-surfaces, ui-mobile-only                                                  ui-all-surfaces, ui-mobile-only                                                  PASS
7b.web-mobile      flag off: web-mobile operator list without gated                            ui-all-surfaces, ui-mobile-only                                                  ui-all-surfaces, ui-mobile-only                                                  PASS
7c                 admin enables flag via POST /admin/flags                                    200                                                                              200                                                                              PASS
7d.server-desktop  flag on: server-desktop operator list with gated                            flag-gated-panel, server-backend-probe, ui-all-surfaces, ui-desktop-apps-only    flag-gated-panel, server-backend-probe, ui-all-surfaces, ui-desktop-apps-only    PASS
7d.client-desktop  flag on: client-desktop operator list with gated                            flag-gated-panel, ui-all-surfaces, ui-desktop-apps-only                          flag-gated-panel, ui-all-surfaces, ui-desktop-apps-only                          PASS
7d.pwa-desktop     flag on: pwa-desktop operator list with gated                               flag-gated-panel, ui-all-surfaces                                                flag-gated-panel, ui-all-surfaces                                                PASS
7d.web-desktop     flag on: web-desktop operator list with gated                               flag-gated-panel, ui-all-surfaces                                                flag-gated-panel, ui-all-surfaces                                                PASS
7d.pwa-mobile      flag on: pwa-mobile operator list with gated                                flag-gated-panel, ui-all-surfaces, ui-mobile-only                                flag-gated-panel, ui-all-surfaces, ui-mobile-only                                PASS
7d.web-mobile      flag on: web-mobile operator list with gated                                flag-gated-panel, ui-all-surfaces, ui-mobile-only                                flag-gated-panel, ui-all-surfaces, ui-mobile-only                                PASS
7e                 flag on: gated module on web-mobile operator token gets 200                 200                                                                              200                                                                              PASS
7f                 server process not restarted across flag change                             pid 94820 running                                                                exitCode=null                                                                    PASS
7g                 config file re-read: flag off again removes gated for admin on web-desktop  ui-all-surfaces                                                                  ui-all-surfaces                                                                  PASS
7h                 config file re-read: gated module gets 403 again                            403                                                                              403                                                                              PASS
7i                 non-admin cannot change flags (403)                                         403                                                                              403                                                                              PASS
7j                 anonymous cannot change flags (401)                                         401                                                                              401                                                                              PASS

P3 MATRIX rows=53 pass=53 fail=0 verdict=PASS
```

(pid differs per run; the value above is from the run that produced this table.)

## Findings

- F1 (observed): Bun and the WHATWG URL parser normalize a raw `..` before routing. `GET /plugins/<id>/1.0.0/../../server.ts` and `GET /plugins/<id>/1.0.0/..` reach the server as paths that do not match the route, so the answer is 404 (rows 6c, 6d). The 400 guard in `parsePluginPath` is reached only by percent-encoded forms (rows 6a, 6b). `fetch` also normalizes dot segments on the client side (first run, row 6d).
- F2 (design, observed in code): the role is bound at pairing. The operator sends `role` in `POST /pair` under the admin secret, and the role is then signed into the token. Nothing in the token proves who the device is; the admin secret is one shared value.
- F3 (design, observed in code): the surface hint is ignored (rows 2a to 2c). A hint that narrows the set is not built; narrowing would need a separate parameter, and it is not verified that one is needed.
- F4 (design, observed in code): grants and the token key live in process memory. The key is random per start unless `P3_SERVER_KEY` is set. A restart therefore invalidates all tokens and grants. Not verified: no restart test was run.
- F5 (design, observed in code): pairing the same `deviceId` again replaces the grant, so older tokens for that device stop matching (exact grant comparison). Not verified: no test covers re-pairing.
- F6 (observed): changing a flag through `POST /admin/flags` or by editing the flags file takes effect on the next request, with the same server pid (rows 7c to 7h). Flag names are restricted to the names used in the catalogue (`FLAG_NAMES`).
- F7 (observed): a server-kind module is never listed for a browser surface, and its URL is refused with 403 for every browser surface and for `client-desktop` (rows 4d, 5b to 5d). It is served only to `server-desktop` (row 5a).

## Not verified

- Browser or webview behavior (P1, P2). TLS and the private CA. Service workers (P4).
- Concurrency, load, grant persistence, revocation, and restart behavior (F4, F5).
- Node runtime: `server.ts` uses `Bun.serve` and `import.meta.dir`, so it runs only under Bun.
- Windows, Linux, and arm64.

## Risk

item 2: the authorization in this spike is a model. One shared admin secret from the environment, an in-process HMAC key, no device proof of possession, no TLS, no revocation endpoint, and grants kept in memory. It shows that the URL gate and the intersection rules hold together over HTTP. It is not production authorization.
