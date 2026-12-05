# D1 LAN discovery by DNS-SD (mDNS): evidence

Question: can a server on the LAN announce itself so a desktop client lists "servers" like a printer app, without typing an address?

Scope: spike in `tools/spikes/d1-discovery/` (`advertise.ts`, `probe.ts`, `rust-browser/`). Everything ran on one Mac (macOS arm64, `192.168.1.9`, Wi-Fi). No second host, no phone, no Windows, no Linux. Reference practice: printers use Bonjour (mDNS + DNS-SD), see CUPS "Using Network Printers" and Apple's Bonjour Printing Specification 1.2.1.

## Design measured

- Server: `bonjour-service@1.4.4` (pure TypeScript) under Bun publishes `_lanst._tcp` with the port and TXT `v=1`, `id=<name>`.
- TypeScript client: the same library browsing from the probe process.
- Rust client: `mdns-sd@0.22.1` (the crate behind `tauri-plugin-mdns`) in `rust-browser/`, built outside the repo (`CARGO_TARGET_DIR` in a temp dir), cargo 1.94.1.

## Results

`bun tools/spikes/d1-discovery/probe.ts` (from `tools/spikes`): exit `0`, `D1 RESULT PASS rows=5 fail=0`.

```
D1.1 both servers are listed                       yes   PASS
D1.2 port is carried                               4101  PASS
D1.3 TXT metadata is carried                       1:store-alpha  PASS
D1.4 graceful stop removes the entry               yes   PASS
D1.5 the other server stays listed                 no    PASS
info: first seen after about 960 ms
info: after SIGKILL the entry was NOT removed within 15 s
```

Rust browser against two Bun advertisers: both instances resolved with `port=4101/4102`, `v="1"`, `id="store-alpha"/"store-beta"` and the addresses `192.168.1.9` plus the IPv6 ones; after a graceful stop of one, a fresh browse listed only the other.

## Reading

- A TypeScript server and a Rust client interoperate over DNS-SD. The list/select flow is feasible for a desktop shell.
- A killed server stays listed until its record expires (TTL, typically minutes). The client has to verify an entry (a request to `/api`) before showing it as available.
- Discovery tells where a server is; it does not tell the client it is trusted. Trust still needs the pairing step (ADR-007): pick the server in the list, type the one-time code shown by the admin, receive the per-device token.

## Not verified

- Any browse from another host: all runs were on the same machine, so multicast across the Wi-Fi was not exercised. A phone or a second computer is needed.
- Browsers cannot browse mDNS. A browser client (Chrome on the A35) has no discovery; only native code (Tauri/Rust, Android NSD, iOS Bonjour) can.
- `tauri-plugin-mdns` itself: it was not built. Its README says desktop and Android only, iOS not supported (documentation, not measured).
- Windows firewall and Linux (Avahi) behaviour, Wi-Fi with client isolation, multiple VLANs.
- The record TTL after a kill: only that 15 s was not enough.
