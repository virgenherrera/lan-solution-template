# Discovery

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** Can a server announce itself on the LAN so a desktop client lists servers without typing an address?

**Answer.** YES on one machine: a Bun advertiser and a Rust browser interoperate over DNS-SD (mDNS). Nothing across two hosts was measured. Browsers have no discovery: D1 states that only native code can browse. Discovery is not trust; pairing is ([ADR-007](../architecture/adr/ADR-007-companion-apps-and-qr-pairing.md), addendum).

## Minimal code

Advertise (`bonjour-service@1.4.4`, under Bun):

[`tools/spikes/d1-discovery/advertise.ts` L5-L12](../../tools/spikes/d1-discovery/advertise.ts#L5-L12)

```ts
const bonjour = new Bonjour();
bonjour.publish({
  name,
  type: 'lanst',
  protocol: 'tcp',
  port: Number(port),
  txt: { v: '1', id: name, api: '/api' },
});
```

Browse (`mdns-sd@0.22.1`, Rust):

[`tools/spikes/d1-discovery/rust-browser/src/main.rs` L8-L23](../../tools/spikes/d1-discovery/rust-browser/src/main.rs#L8-L23)

```rust
    let rx = daemon.browse("_lanst._tcp.local.").expect("browse");
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if let Ok(ev) = rx.recv_timeout(Duration::from_millis(200)) {
            match ev {
                ServiceEvent::ServiceResolved(i) => {
                    let addrs: Vec<String> = i.get_addresses().iter().map(|a| a.to_string()).collect();
                    println!(
                        "RESOLVED name={} port={} v={:?} id={:?} addrs={}",
                        i.get_fullname(),
                        i.get_port(),
                        i.get_property_val_str("v"),
                        i.get_property_val_str("id"),
                        addrs.join(",")
                    );
                }
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| `bun tools/spikes/d1-discovery/probe.ts` | exit 0, `D1 RESULT PASS rows=5 fail=0`; first seen after about 960 ms | one Mac, macOS arm64, `192.168.1.9`, Wi-Fi | [d1-discovery.md](../evidence/d1-discovery.md) |
| Rust browser against two Bun advertisers | both resolved with port, `v`, `id` and addresses | same | same |
| Graceful stop removes the entry; the other stays | yes | same | same |
| After SIGKILL | entry NOT removed within 15 s ([probe.ts L79-L84](../../tools/spikes/d1-discovery/probe.ts#L79-L84)) | same | same |

## Limits

- A killed server stays listed until its record expires; the client has to verify an entry with a request before showing it as available.
- "Browsers cannot browse mDNS" is written in D1 as a reading; no command in the repository tests a browser.
- `tauri-plugin-mdns` was not built; its README claim (desktop and Android only) is documentation, not measured.

## Not verified

Any browse from another host or a phone (multicast across the Wi-Fi was not exercised); Windows firewall and Linux (Avahi); Wi-Fi client isolation and several VLANs; the record TTL after a kill (15 s was not enough).
