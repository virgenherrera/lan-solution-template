# Pairing and devices

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** Can a phone on the LAN be admitted by a QR code, receive a token of its own, and lose it when the administrator revokes it?

**Answer.** YES, in a spike: plain http, in-memory state, Q1 passed 17 of 17 rows plus a real camera scan on a physical Android phone and an iPhone. It is not in the gateway ([ADR-007](../architecture/adr/ADR-007-companion-apps-and-qr-pairing.md) decision 3, not built).

## Minimal code

Redeem a one-time code for a per-device token (the server keeps only digests):

[`tools/spikes/q1-qr-pairing/server.ts` L96-L109](../../tools/spikes/q1-qr-pairing/server.ts#L96-L109)

```ts
      const entry = codes.get(sha(body.code));
      if (entry === undefined) return json(404, { error: 'unknown code' });
      if (entry.used) return json(410, { error: 'code already used' });
      if (entry.expires <= Date.now())
        return json(410, { error: 'code expired' });
      entry.used = true;
      const token = randomBytes(32).toString('base64url');
      const id = randomBytes(6).toString('hex');
      devices.set(sha(token), {
        id,
        name: typeof body.name === 'string' ? body.name : 'device',
        revoked: false,
      });
      return json(201, { token, deviceId: id });
```

Authorize by bearer token; a revoked device gets 401:

[`tools/spikes/q1-qr-pairing/server.ts` L111-L119](../../tools/spikes/q1-qr-pairing/server.ts#L111-L119)

```ts
    if (req.method === 'GET' && pathname === '/api/whoami') {
      const match = /^Bearer (\S+)$/.exec(
        req.headers.get('authorization') ?? '',
      );
      const device =
        match?.[1] === undefined ? undefined : devices.get(sha(match[1]));
      if (device === undefined || device.revoked)
        return json(401, { error: 'unauthorized' });
      return json(200, { deviceId: device.id, name: device.name });
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| Pairing, authorization, single use, expiry, revoke | 17 of 17 rows, run twice | Mac `192.168.1.9`; Galaxy A35, Android, Chrome 134, `192.168.1.14` | [q1-qr-pairing.md](../evidence/q1-qr-pairing.md) |
| Real camera scan of the QR, Android | paired, then authorized 511 ms later | Galaxy A35 | same |
| Real camera scan of the QR, iPhone | paired, authorized 587 ms later; after revoke the page reported 401 about 10 s later (polling and lag not separated) | iPhone, iOS 18_7, Brave (WebKit) | same |
| Admin routes answer loopback only | 403 from the LAN address | same | same |
| Surface manifest resolved from a signed token | 53 of 53 checks; a model, no device proof | Darwin 27.2.0 | [p3-surface-manifest.md](../evidence/p3-surface-manifest.md); `bun tools/spikes/p3-surface-manifest/matrix.ts` |

## Limits

- The code and the token cross the LAN in clear text (ADR-007 decision 4).
- A code leaked before use is won by the first redeemer.
- The P3 token model ([tokens.ts](../../tools/spikes/p3-surface-manifest/tokens.ts#L31-L56)) has no TLS, revocation or persistence.

## Not verified

Persistence of devices and tokens across a restart; token lifetime and renewal; brute-force limits on the code; Windows, Linux, and the desktop window as a paired client; other iPhone browsers or iOS versions; how many taps the Samsung camera banner needs.
