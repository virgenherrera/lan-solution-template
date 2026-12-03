# ADR-007: Companion apps without offline, device pairing by QR with a per-device token, encryption later

- Status: accepted as direction (2026-12-03). Not built: the pairing flow, the token store and any LAN encryption do not exist in the tree.
- Date: 2026-12-03
- Relates to: [ADR-006](ADR-006-http-same-origin-on-the-lan.md) (decisions 3 and 7 are refined here); evidence [k1-http-lan.md](../../evidence/k1-http-lan.md), [k2-native-federation.md](../../evidence/k2-native-federation.md), [p3-surface-manifest.md](../../evidence/p3-surface-manifest.md), [i1-pinned-https.md](../../evidence/i1-pinned-https.md)

## Decision

1. **Every client is a companion of its own LAN server.** A phone, a tablet or a desktop window reads and writes through the gateway on the LAN. No client is required to work offline, so no service worker and no installable PWA are required. The PWA code stays in the tree and stays parked.
2. **Plain http on the LAN is the transport for the next stage.** On a physical Android phone (Galaxy A35, Chrome 134) the LAN address opens with no certificate step, a same-origin fetch and a dynamic import work (K1.6), and a real Native Federation remote loads (K2). The secure-context APIs are absent there, and nothing required depends on them (K3).
3. **A device is admitted by pairing, not by a shared password.** The server host shows a QR code to its administrator; the client scans it and receives a token bound to that device; the server can revoke the token. The token model is the one measured in P3 (53 of 53 checks, HTTP only, no device proof). The QR payload, the token lifetime, storage and revocation are not designed yet.
4. **Encryption on the LAN is a later step taken in the client, not through browser trust.** The route that needs no certificate authority is a native client that pins one server key (probe I1, plain Rust). It is not built. Until it is, anyone on the same wireless LAN can read and alter the traffic; this is accepted only while no real data is stored. This replaces the exit condition of ADR-006 decision 7 with a named next step; the condition itself stays.

## Why

Vendor documentation read on 2026-12-03 (not reproduced in this repository):

- Eleventa MultiCaja: one Windows computer is the main cash register and hosts the database server, the other computers connect over the LAN, and it works without Internet. Its LAN guide describes a router and cables; no transport encryption is described.
- CONTPAQi Comercial Start/Pro: terminals connect to a SQL Server on the LAN with a user and password and need firewall ports opened on the server. Its application server lists a separate SSL port pair; nothing is said about the rest.
- The phone app of Eleventa ("pulso eleventa") goes through the vendor cloud and pairs with a QR code that only the administrator sees, or with an e-mail and a password.

The pattern of these products: thick clients talk to a database on the LAN with no browser and no certificate infrastructure, and phones are paired with a QR code. None of them serves a browser app over https inside the LAN. Not verified: whether they encrypt LAN traffic, and anything about their internals.

## Alternatives rejected

- **A publicly issued certificate per install to get a secure context.** It would buy offline support in a browser, which is not required, and it contradicts "no Internet" at set-up.
- **A private CA installed on every device.** Dropped by ADR-006 decision 4: not tap-free on iOS (research, not measured here).
- **A shared password for all devices.** One leaked password admits every device and cannot be revoked per device.

## Not verified

- An iPhone reaching the gateway itself over http: only the Q1 pairing page was run on an iPhone (see [q1-qr-pairing.md](../../evidence/q1-qr-pairing.md)); the earlier iPhone attempt was over https with an untrusted certificate.
- Windows and Linux clients.
- The pairing flow inside the gateway: not built; spike Q1 measured the flow in memory.
- Pinned-key encryption inside a companion app.

## Addendum 2026-12-03: desktop clients discover, they do not scan

A desktop client has no camera flow. It lists the servers announced on the LAN through DNS-SD (the way printer apps do), the user picks one, and the same one-time code (typed instead of scanned) is redeemed for a per-device token. Discovery is not trust: only the code grants a token. Spike D1 measured a Bun advertiser and a Rust browser on one Mac ([`d1-discovery.md`](../../evidence/d1-discovery.md)); nothing across two hosts, and browsers cannot browse mDNS.
