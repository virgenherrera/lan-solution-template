# Diagrams

[Home](../../README.md) | [Docs](../README.md) | [Overview](overview.md) | [Runtime options](runtime-options.md)

Every diagram restates facts that another page proves with a command or a test; the page is named under each diagram. A box drawn with a dashed border or labelled "not built" does not exist in the tree. Nothing here adds a fact.

## 1. Projects and what each one is

Source: [overview.md](overview.md), Projects.

```mermaid
flowchart LR
  subgraph apps
    gw[api-gateway<br/>Nest on Bun]
    web[web<br/>Angular]
    desk[desktop<br/>Tauri 2 host, Rust]
  end
  subgraph libs
    cfg[config<br/>zod contract]
    tls[tls<br/>load key and cert files]
  end
  subgraph tools
    mig[migrations<br/>TypeScript schema, SQL generator]
    spikes[spikes<br/>throwaway probes]
  end
  subgraph tests
    gwe[api-gateway-e2e]
    dke[desktop-e2e]
  end
  web -->|build output embedded| gw
  mig -->|generated SQL, manifests| gw
  cfg --> gw
  tls --> gw
  gw -->|compiled binary = sidecar| desk
  gwe -.black-box.-> gw
  dke -.black-box.-> desk
```

## 2. Process tree at run time

Source: [overview.md](overview.md), Supervisor and sidecar protocol and Desktop host.

```mermaid
flowchart TD
  host[Tauri host<br/>apps/desktop] -->|spawns, no arguments| sup[Supervisor<br/>binary, no args]
  sup -->|--service gateway| g[gateway child<br/>listens on net.port]
  sup -->|--service extension-host| x[extension-host child<br/>stub: ready, ping/pong]
  sup --> db[(SQLite file)]
  g --> db
  win[window or browser or phone] -->|http, one origin| g
  host -->|loads URL once status running| win
```

## 3. Sidecar status protocol (stdout JSON lines)

Source: [overview.md](overview.md), Sidecar protocol.

```mermaid
stateDiagram-v2
  [*] --> starting
  starting --> running: every child ready
  running --> restarting: a child ends
  restarting --> running: every child ready again
  restarting --> failed: restart budget spent (exit 75)
  starting --> failed: ready timeout, budget spent
  running --> stopped: stdin shutdown, EOF or SIGTERM
  failed --> [*]
  stopped --> [*]
```

## 4. Boot order

Source: [overview.md](overview.md), Persistence and Supervisor.

```mermaid
sequenceDiagram
  participant S as Supervisor
  participant D as SQLite
  participant G as gateway child
  participant X as extension-host child
  S->>S: config, dirs
  S->>D: migrate once, schema gate, app_meta runtime_version
  S->>D: close
  S->>G: spawn --service gateway (registry order)
  G->>D: handshake (last migration version and checksum), read-only schema gate
  G->>G: load tls files if configured
  G->>G: listen on net.port
  G-->>S: IPC ready
  S->>X: spawn --service extension-host (registry order)
  X-->>S: IPC ready
  S->>X: ping
  X-->>S: pong
  S-->>S: emit status running
```

A database failure in either role prints one `db:` line and exits 70 before any listen.

## 5. Restart policy per child

Source: [overview.md](overview.md), Restart policy.

```mermaid
flowchart TD
  A[child ends] --> B{restarts inside restartWindowMs<br/>more than maxRestarts?}
  B -- yes --> F[failed: kill other children, exit 75]
  B -- no --> C[delay = min of restartBackoffBaseMs x 2^n and 30000 ms, 20 percent jitter]
  C --> D[spawn child again]
  D --> E{ready within readyTimeoutMs?}
  E -- yes --> G{stable for stableResetMs?}
  G -- yes --> H[clear the counter]
  E -- no --> I[kill process group, count a failure] --> A
```

## 6. Request routing

Source: [overview.md](overview.md), Request routing.

```mermaid
flowchart LR
  req[request] --> r{path starts with /api?}
  r -- yes --> api[Nest controllers:<br/>/api/health, /api/vectors, ...]
  r -- no --> blob[serve-blob controller:<br/>embedded Angular assets]
```

## 7. Pairing by QR with a per-device token (spike Q1, not in the gateway)

Source: [reference/pairing-and-devices.md](../reference/pairing-and-devices.md), [ADR-007](adr/ADR-007-companion-apps-and-qr-pairing.md) decision 3.

```mermaid
sequenceDiagram
  participant A as administrator on the server host
  participant S as server
  participant C as client (phone or desktop)
  A->>S: ask for a one-time code
  S-->>A: QR code
  C->>A: scan QR
  C->>S: redeem code, device name
  alt unknown code
    S-->>C: 404
  else used or expired
    S-->>C: 410
  else valid
    S-->>C: 201 token and deviceId (server keeps digests only)
  end
  A->>S: revoke device
  C->>S: request with token
  S-->>C: rejected
```

## 8. Discovery is not trust (spike D1, one machine)

Source: [reference/discovery.md](../reference/discovery.md).

```mermaid
flowchart LR
  s[server] -->|DNS-SD advertise, type lanst| n((LAN))
  n -->|DNS-SD browse| dc[native client, Rust]
  b[browser] -. cannot browse mDNS .-> n
  dc -->|then pairing decides trust| s
```

## 9. Runtime layouts compared (R2)

Source: [runtime-options.md](runtime-options.md), O2, O3 and the cold start paragraph.

```mermaid
flowchart TD
  a["(a) one compiled binary<br/>105 MB PSS total, fastest cold start (baseline)"]
  b["(b) runtime binary + JS service bundles<br/>82 to 84 MB PSS, cold start 1.48-1.51x"]
  c["(c) (b) with --bytecode<br/>cold start 1.08-1.26x"]
  d["(d) Nest in the supervisor only, loaded as a bundle<br/>98.4 MB tree, cold start 1.70-1.79x"]
  a --- b --- c
  b --- d
```

Numbers: containers linux/arm64, 512 MB cap, relative only; not a Raspberry Pi time. See [r2-cold-start](../evidence/r2-cold-start.md).

## 10. Where plugins could run (O7)

Source: [runtime-options.md](runtime-options.md), O7. A respawn policy for plugin children is not built.

```mermaid
flowchart LR
  subgraph one child per plugin
    h1[host] --> p1[plugin child]
    h1 --> p2[plugin child]
  end
  subgraph in the host process
    h2[host + 20 plugins]
  end
  subgraph Worker per plugin
    h3[host] --> w1[Worker]
    h3 --> w2[Worker]
  end
  subgraph inside the gateway
    g[gateway + plugins]
  end
```

Measured for 20 plugins: 90 MB (host process), 153 MB (child each), 212 MB (Worker each), 83 MB (inside the gateway). Isolation under OOM: only the child dies with child processes.

## 11. Gates and the pipeline an implementer writes (CI is not built here)

Source: [quality-gates.md](../quality-gates.md), [ci-guide.md](../ci-guide.md).

```mermaid
flowchart LR
  c[commit] --> pc[pre-commit: lint-staged]
  pc --> pp[pre-push: test:static + test:types:quick]
  pp --> ci[pipeline: not built by design]
  ci --> e2e[test:e2e]
  ci --> aud[securityCheck]
```

## 12. Target shape: one monolithic sidecar (ADR-008)

Source: [ADR-008](adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md). Solid boxes exist in the tree; dashed boxes are not built.

```mermaid
flowchart TD
  host[Tauri host or a service manager] -->|spawns| bin
  subgraph bin[one compiled binary, roles by argv]
    sup[supervisor: migrates once, launches and restarts]
    lb[load balancer: TCP proxy, only if needed]:::notbuilt
    ctl[ctl restart over a unix socket]:::notbuilt
    sup --> g1[gateway]
    sup --> g2[gateway, second instance]:::notbuilt
    sup --> x[extension-host]
    lb --> g1
    lb --> g2
    ctl --> sup
  end
  ui[Angular UI: zoneless, signals] -->|http, one origin| lb
  ui -.->|today, one gateway| g1
  classDef notbuilt stroke-dasharray: 5 5
```
