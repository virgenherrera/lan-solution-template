# Q1 device pairing by QR and per-device token: evidence

Question: can a client on the LAN be admitted with a one-time pairing code carried by a QR, receive a token of its own, and lose it when the administrator revokes it?

Scope: spike in `tools/spikes/q1-qr-pairing/` (`server.ts`, `probe.ts`). Plain http on `0.0.0.0`, in-memory state, no persistence, no TLS, no product code (`apps/` untouched). Decision it supports: [ADR-007](../architecture/adr/ADR-007-companion-apps-and-qr-pairing.md), decision 3. Everything not listed below is "not verified".

## Design measured

- The administrator route (`POST /admin/pair-code`, `GET /admin/devices`, `POST /admin/revoke`) answers only a peer on loopback.
- A code is 16 random bytes (base64url), stored as a sha256 digest, single use, expires after `ttlMs` (3000 ms in the probe).
- Redeeming a code returns a 32-byte random token and a device id; the server stores only the token digest. Revocation is a flag on the device.
- A request is authorized by `Authorization: Bearer <token>` at `GET /api/whoami`.

## Command and result

`bun tools/spikes/q1-qr-pairing/probe.ts` (repo root, Android phone connected over USB debugging): exit `0`, last line `Q1 RESULT PASS rows=17 fail=0`, run twice with the same result. The Mac at `192.168.1.9`, the phone at `192.168.1.14` (Samsung Galaxy A35, Chrome 134), opened with `adb shell am start -a android.intent.action.VIEW -d "http://192.168.1.9:<port>/?c=<code>" com.android.chrome`. The page redeems the code, keeps the token in `localStorage`, and reports each authorization state change to the server.

```
Q1.1 admin creates a code from loopback              201   PASS
Q1.2 admin route refused from the LAN address        403   PASS
Q2.1 whoami without token                            401   PASS
Q2.2 whoami with a made-up token                     401   PASS
Q3.1 a fresh code is redeemed                        201   PASS
Q3.2 the token authorizes                            200   PASS
Q3.3 the same code twice                             410   PASS
Q3.4 unknown code                                    404   PASS
Q4.1 expired code                                    410   PASS
Q5.0 adb opened the pairing URL on the phone         0     PASS
Q5.1 phone redeemed the code                         yes   PASS
Q5.2 phone address differs from the Mac              yes   PASS
Q5.3 phone sends its token and is authorized         yes   PASS
Q6.1 admin lists the phone as a device               yes   PASS
Q6.2 admin revokes it                                200   PASS
Q6.3 phone is refused after revocation               yes   PASS
Q6.4 the Mac token is untouched                      200   PASS
```

`pnpm exec nx run spikes:test:types` exit `0`.

## QR round trip

`pnpm dlx qrcode@1.5.4 -o q.png "http://192.168.1.9:23456/?c=abcDEF123_-xyz"` produced a PNG; `jsqr@1.4.0` with `pngjs@7.0.0` decoded it to the same URL. Only the encode and decode of the image were measured.

## Not verified

- Persistence of devices and tokens across a restart, token lifetime and renewal, brute-force limits on the code.
- A code leaked on the LAN before its use (the first redeemer wins).
- Windows, Linux; the desktop window as a paired client; other iPhone browsers or iOS versions.
- Encryption: the code and the token cross the LAN in clear text (ADR-007 decision 4).

## Camera scan on a physical phone (2026-12-03)

`bun tools/spikes/q1-qr-pairing/server.ts 24777 <reportFile> 600000` on the Mac, one code created from loopback, its pairing URL turned into a 700 px PNG with `pnpm dlx qrcode@1.5.4` and shown on the Mac screen in Preview. The Galaxy A35 camera app (opened with `adb shell am start -a android.media.action.STILL_IMAGE_CAMERA`) was pointed at the screen by the owner. The server received, from `192.168.1.14`, `{"state":"paired","deviceId":"770ee6ec34ad","isSecureContext":false}` and 511 ms later `{"state":"authorized"}`; `GET /admin/devices` then listed that device with `revoked: false`, and Chrome was the foreground app on the phone. So a real camera scan of the QR opened the URL, redeemed the code and authorized the device. Not measured: how many taps the Samsung camera banner needed, and other camera apps.

## iPhone camera scan (2026-12-03)

Same server and flow as the Android scan (`server.ts` on the Mac, code created from loopback, QR shown in Preview). The owner's personal iPhone (user agent `iPhone OS 18_7`, browser Brave, which is the default on that phone and not Safari; `192.168.1.10`, same Wi-Fi; Brave on iOS runs on WebKit) scanned the QR with the stock camera. The server received `{"state":"paired","deviceId":"57fb9df7a54e","isSecureContext":false}` and 587 ms later `{"state":"authorized"}`; `GET /admin/devices` listed the device with `revoked: false`. After `POST /admin/revoke?id=57fb9df7a54e` returned `200`, the page reported `{"state":"unauthorized-401"}` about 10 s later (its polling interval and the report lag were not separated). The owner disabled iCloud Private Relay, cellular data and Wi-Fi Assist beforehand; which of those mattered was not measured. Plain http, no certificate warning appeared in the report (none can be observed from the server side).
