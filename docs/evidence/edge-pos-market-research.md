# Edge point-of-sale products: does the sidecar need a load balancer?

Date: 2026-12-07. Question: ADR-008 decision 3 left an optional TCP-proxy balancer inside the sidecar. Do established edge and point-of-sale products run a local server on the store device, and do any of them balance across processes on one machine?

The web sources below are dated and are not reproducible by a command: pages change. A claim states a fact only if the page said it on the date read. Everything else is "not verified".

## Method

- 5 read-only web researchers (R1 Eleventa and Aspel, R2 CONTPAQi, R3 Soft Restaurant and restaurant POS, R4 international rivals, R5 process supervision), each with a source URL and the date read per claim.
- The parent fetched 14 of the cited pages again and checked the quoted figures: all matched (Eleventa differed only in formatting).
- Two synthesis passes (market; supervision crossed with the repo evidence) were done by the parent, not by separate agents: the independent verifier agent was not admitted for a non-high-risk task.
- One architect pass (Opus) took only the two syntheses and the ADR-008 wording, and gave the verdict.
- The search provider rate-limited many queries, so several vendor pages were read only as search snippets; those rows are marked `no` below.

## Claims

| Product or topic             | Claim                                                                                                                                                                                       | Source                                                                                                                                                                           | Read       | Verified                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------- |
| eleventa 5                   | Windows only; 1 GHz CPU; 4 GB RAM (Windows 7) or 8 GB (Windows 10 and later); 2 GB disk; internet only for invoices, top-ups and services                                                   | https://eleventa.com/aprender/bienvenido                                                                                                                                         | 2026-12-07 | yes                     |
| eleventa MultiCaja           | LAN with a switch or router; one PC named "Caja Principal (Servidor)"                                                                                                                       | same page (LAN), manual PDF snippet (server name)                                                                                                                                | 2026-12-07 | LAN yes; server name no |
| Aspel SAE 10                 | 2 GB RAM, Core2 2 GHz, 610 MB disk; Firebird 5.0 on new installs (or SQL Server 2012 and later); one `.FDB` per company                                                                     | https://saeportaldeclientes.aspel.com.mx/descargar-tu-sistema/ and `.../preguntas-frecuentes-base-de-datos-y-reestructuracion/`                                                  | 2026-12-07 | yes                     |
| Aspel CAJA                   | Up to 99 points of sale; some functions work offline, card payment and inventory updates need internet                                                                                      | https://www.siigo.com/mx/sistema-de-punto-de-venta-aspel-caja/                                                                                                                   | 2026-12-07 | yes                     |
| CONTPAQi Comercial Start/Pro | Minimum Core i3 or Athlon, 4 GB RAM, 550 MB disk; databases only in SQL Server from 10.1.0 (Express is free and size-limited)                                                               | https://conocimiento.blob.core.windows.net/conocimiento/Manuales/Instalacion_Sistemas_CONTPAQi/requerimientos_del_equipo_de_computo_print.html and `.../introduccion_print.html` | 2026-12-07 | yes                     |
| CONTPAQi Comercial Premium   | Server and terminal install: service `Saci_CONTPAQi` and "un proceso CONTPAQiComercial.exe del lado del servidor, por cada terminal conectada" (Start and Pro: not verified)                | `.../consideraciones_3_print.html`                                                                                                                                               | 2026-12-07 | yes (Premium only)      |
| Soft Restaurant 12           | Server PC holds SQL Server 2019 Express; server and point of sale minimum 4 GB, Core i3, 20 GB, Windows 10; Pro: "máximo diez unidades (nodos) conectadas por red y una sola base de datos" | https://softrestaurant.com/docs-manual-interactivo-soft-restaurant-12                                                                                                            | 2026-12-07 | yes                     |
| Toast                        | One local hub per restaurant (hardwired device) relays orders to LAN devices while offline                                                                                                  | https://doc.toasttab.com/doc/platformguide/platformOfflineModeLocalSync.html                                                                                                     | 2026-12-07 | yes                     |
| Lightspeed K-Series          | One active POS device stores data; passive devices send to it over the LAN                                                                                                                  | https://k-series-support.lightspeedhq.com/hc/en-us/articles/53028167251867-Offline-POS-functionality                                                                             | 2026-12-07 | yes                     |
| Loyverse                     | Sales stored on the device while offline and synced later; no local server described                                                                                                        | https://help.loyverse.com/help/offline-work-of-pos                                                                                                                               | 2026-12-07 | yes                     |
| Odoo IoT Box                 | Based on a Raspberry 4 (vendor FAQ)                                                                                                                                                         | https://www.odoo.com/app/iot-faq                                                                                                                                                 | 2026-12-07 | yes                     |
| PM2                          | Cluster mode balances across CPUs; the application must hold no internal state                                                                                                              | https://pm2.io/docs/runtime/guide/load-balancing/                                                                                                                                | 2026-12-07 | yes                     |
| Node cluster                 | Round-robin by the primary is the default on every platform except Windows                                                                                                                  | https://nodejs.org/api/cluster.html                                                                                                                                              | 2026-12-07 | yes                     |
| SQLite WAL                   | Readers do not block writers; only one writer; all processes on the same host                                                                                                               | https://www.sqlite.org/wal.html                                                                                                                                                  | 2026-12-07 | yes                     |
| Every product                | Requests per second, simultaneous users per site, process count (except CONTPAQi Premium), offline behavior of Soft Restaurant and CONTPAQi                                                 | none found                                                                                                                                                                       | 2026-12-07 | not verified            |
| Parrot, Wansoft              | Server, database, hardware, throughput                                                                                                                                                      | none found                                                                                                                                                                       | 2026-12-07 | no evidence             |

## What the data supports

- The pattern is one server role per site holding one database engine; scale is N terminals against one PC of the 4 to 8 GB class. Where processes multiply (CONTPAQi Premium), it is one process per connected terminal, not replicas of the same server behind a front balancer.
- Rivals avoid a server: the device stores and syncs (Loyverse, Square), or one device is the hub (Toast, Lightspeed, Odoo IoT Box).
- No source says any product balances load across replicas of its server on one machine. Vendors publish no internals, so absence is not proof.
- PM2 cluster mode and Node cluster balance across CPUs. SQLite keeps one writer, so a write-heavy store workload gains no throughput from a second gateway process.

## What the data does not support

- Requests per second any product handles, and whether one process covers a site.
- The real memory cost of a second Nest gateway instance: the 80.3 MB (proxy) and 57.0 MB (cluster) totals in [r2-load-balance](r2-load-balance.md) are for a bare `node:http` process, not the gateway. The gateway alone is 61.7 to 65.0 MB PSS ([r2-bytecode](r2-bytecode.md)).
- Any behavior on real small-device hardware (no Raspberry Pi was used).

## Verdict (architect pass, parent-reviewed)

Do not build the balancer now. One gateway instance per site; supervision stays (built, measured).

Reasons: no market source shows replica balancing on one machine; SQLite has one writer; the proxy costs a third process and has no failover ([r2-load-balance](r2-load-balance.md) line 26); no real workload needs it ([ADR-008](../architecture/adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md)).

Threshold that would reopen it (all values are parameters the owner sets; none is measured here):

| Field      | Value                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Metric     | p95 latency and requests per second of one gateway under offered load = peak terminals per site times the per-terminal rate (the rate is not verified) |
| Trigger    | One gateway at 90% of one CPU core or more for 60 s or more, and p95 above the owner's latency target                                                  |
| Read share | The balancer helps read-heavy load only; if the load is write-bound, do not build it                                                                   |
| Hardware   | Raspberry Pi 4 class and the owner's minimum device (not measured)                                                                                     |
| Method     | Load generator on another LAN host, `ps -o %cpu,rss` every 5 s, `Pss` from `/proc/<pid>/smaps_rollup`, at least 3 runs                                 |

Next experiment, not run: with the compiled binary on the target device, run `pnpm dlx autocannon -c N -d 60 -j http://<device>:<port>/<read-endpoint>` for N = 1, 5, 10, 20 from a second LAN host, sampling CPU and RSS. Result: not verified (no target device in this environment).

Weakest premise: the load model (terminals times a per-terminal rate) has no measured factor. If the real workload is read-heavy and CPU-bound at low terminal counts, this verdict is wrong.
