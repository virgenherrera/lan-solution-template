<!-- toon-meta
fmt: TOON
doc: docs/results/POC-01-Result.md
title: "POC-1 Result"
type: backlog
summary: "Consolidated result of POC-1 slices 1a to 1e: versions, OS and Node matrix, manual edits, deviations and open items."
related[3]: docs/backlog/README.md,docs/results/POC-01c-Result.md,docs/architecture/adr/ADR-001-version-substitutions.md
status: current
updated: 2026-11-10
-->

# POC-1 Result

Consolidated result of POC-1, slices 1a to 1e. Backlog index: [backlog](../backlog/README.md). Slice page: [1c](POC-01c-Result.md). Slices 1a, 1b and 1d are in [Slice findings](#slice-findings-1a-1b-and-1d). Decision record: [ADR-001](../architecture/adr/ADR-001-version-substitutions.md).

## Summary

- POC-1 delivered as five slices. Slices 1a to 1d are delivered (see [backlog index](../backlog/README.md)). Slice 1e is delivered on branch `minor/poc-01e-hardening`, one PR by human decision.
- Root sequence `pnpm install --frozen-lockfile && pnpm securityCheck && pnpm build && pnpm test && pnpm package` exits 0 on the host.
- `securityCheck` runs `pnpm audit --audit-level=high`. It exits 1 when the registry is unreachable (probed offline).
- `pnpm test -- --filter <tag>` is parsed by `tools/scripts/test-filter.ts`. Valid tags exit 0. An unknown tag exits 2 before any step runs. The filter is not passed to Nx.
- Tauri desktop skeleton `apps/desktop` builds with `nx build desktop` and packages with `nx package desktop`. It does not import other apps.
- Version substitutions are recorded in [ADR-001](../architecture/adr/ADR-001-version-substitutions.md).
- Verified on macOS arm64 (host) and Linux arm64 and amd64 in Docker. Not verified on Windows.

## Version verification

Baseline pins come from [02-technology-baseline.md](../requirements/02-technology-baseline.md). Values come from the slice result pages and the 1e reports. "not recorded" means no page or report gives the value. Nothing here is taken from memory.

| Package | Pinned (SRS or REQ) | Version used | Published (when a report has it) | Status |
|---|---|---|---|---|
| Node.js | `>=26.13.0 <27` (REQ-STACK-01) | v26.13.0 | v26 LTS from 2026-10-28 (schedule read in 1a) | verified (local binary); compatibility of the rest of the stack with Node 26 not verified |
| pnpm | `>=12.16.1` (REQ-STACK-02) | 12.16.1 | not recorded | verified (local binary) |
| Nx | discovered after check (REQ-STACK-08) | 24.0.2 | 24.0.2: 2026-10-26T20:25Z; 24.0.3: 2026-10-30T20:41Z (not used) | verified; deviation D1 |
| TypeScript | not pinned in baseline | 6.0.3 | 6.0.3: 2026-04-16; 7.0.2: 2026-07-08 (not used) | decision; deviation D3; not verified against baseline |
| Zod | `>=4.6.7` (REQ-STACK-06) | 4.6.7 | 2026-10-12 | verified (1b, catalog) |
| NestJS `@nestjs/core`, `common`, `testing`, `platform-node` | `12.3.2` (REQ-STACK-04) | 12.3.2 | 2026-10-27T12:03Z | verified on npm; `NodeAdapter` checked at runtime |
| `@nestjs/cli` | not in baseline | 12.0.11 | 2026-10-27T08:14Z | verified; generation for core 12.3.2 beyond the dev run not verified |
| `@nestjs/schematics` | not in baseline | 12.0.12 | not recorded | verified (resolved by the CLI) |
| Angular CLI `@angular/cli` | `>=22.2.5` (REQ-STACK-05) | 22.2.5 | not recorded | verified |
| Angular runtime `@angular/core` packages | `>=22.2.5` (REQ-STACK-05) | 22.2.4 | not recorded | deviation D2; 22.2.5 was not in the registry when checked |
| Tailwind `tailwindcss` | not in baseline | 4.3.3 | not recorded | verified (read from `apps/web-angular/package.json` line 33; not run) |
| `@tailwindcss/postcss` | not in baseline | 4.3.3 | not recorded | verified (read from `apps/web-angular/package.json` line 30; not run) |
| `postcss` | not in baseline | 8.5.32 | not recorded | verified (read from `apps/web-angular/package.json` line 31; not run) |
| rspack `@rspack/core` | not in baseline | 2.3.0 (catalog) | not recorded | verified for the pin (1c); the build was run |
| Tauri CLI `@tauri-apps/cli` | minimum `2.12.5` (REQ-STACK-03) | 2.12.4 (exact) | npm latest 2.12.4; 2.12.5 not on npm | discrepancy D4; not decided |
| Tauri crate `tauri` | minimum `2.12.5` (REQ-STACK-03) | 2.12.5 (`Cargo.lock`) | not recorded | verified (lockfile); `tauri-build` 2.7.4, `tauri-plugin-log` 2.10.1 |
| Rust (`rustc`, `cargo`) | not in baseline | 1.94.1 | not recorded | verified (host, 1e) |
| esbuild | not in baseline | 0.28.2 in 1c, then removed as bundler | not recorded | removed from the SEA build (see note N1) |
| Playwright `@playwright/test` | in the catalog per baseline; no version pinned | 1.64.1 (scratch install, 1d) | not recorded | scratch only, not in the repo; sibling repos use 1.61.0 (observed earlier, not verified) |

Note N1, esbuild: the SEA build moved from esbuild to `@rspack/core` in 1c. `esbuild` stays in the lockfile as an optional peer of `vite` and `vitest`. Removing it needs a change in `vite` or `vitest` (open decision).

## OS and Node matrix

### Host facts

| Item | Value |
|---|---|
| Host OS | macOS 27.2 (build 26B123) |
| Architecture | arm64 |
| Node.js | v26.13.0 |
| pnpm | 12.16.1 |
| rustc and cargo | 1.94.1 |
| Xcode | 27.1 (Command Line Tools installed) |

### Verification by OS and architecture

| OS | Architecture | Status |
|---|---|---|
| macOS 27.2 | arm64 | verified (host; 1c, 1d, 1e) |
| Linux, Debian bookworm, Node container `node:26.13.0-bookworm` | arm64 | verified in Docker (1c) |
| Linux, Debian bookworm | amd64 | verified in Docker, emulated on the arm64 host with `--platform linux/amd64` (1c) |
| Windows | any | not verified |

The Linux checks cover the SEA binary from 1c. They do not cover a Tauri build on Linux or Windows. Linux and Windows Tauri builds are not verified.

### Tauri 2 supported operating systems

Source: [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/), fetched 2026-10-31 (saved in the 1e scratch area). Line numbers as given in the 1e hardening report.

| OS | Page text | Label |
|---|---|---|
| macOS | "macOS Catalina (10.15) and later", line 89 | verified (page text); host 27.2 is above 10.15 (verified by comparison) |
| Windows | "Windows 7 and later", line 90 | verified (page text); not verified on a Windows host. The page names Microsoft Edge WebView2 as the Windows renderer (lines 143, 154) and gives no WebView2 version minimum (WebView2 section, lines 152-155): WebView2 minimum not verified |
| Linux | distributions listed on the page, line 88; no version minimum stated | verified (page text); minimum not verified |

We keep no OS list of our own. Decision 15 in [PROPOSAL](../roadmap/PROPOSAL.md#decision-log) follows Tauri 2.

### Node 26 LTS record

Source: `https://raw.githubusercontent.com/nodejs/Release/main/schedule.json`, read 2026-10-31, entry `v26` (recorded in POC-1a).

| Field | Value |
|---|---|
| start | 2026-05-05 |
| lts | 2026-10-28 |
| maintenance | 2027-10-20 |
| end | 2029-04-30 |

The pin `>=26.13.0 <27` is the v26 LTS line. Compatibility of Nest, Angular, Tauri and Zod with Node 26: not verified.

## Manual edits by slice

Each entry has no CLI route, or the CLI could not write it. Full rows with reasons are in each slice page.

### 1a (page)

- `pnpm-workspace.yaml`: stale `catalog` entry for `nx` removed so the CLI could recreate it. Reason: `pnpm add --save-catalog` did not update an existing entry.
- `.gitignore`: `node_modules/` line added. Reason: no CLI writes it.

### 1b (page)

- `pnpm-workspace.yaml`: `packages:` list (`apps/*`, `libs/*`). Reason: no CLI writes the package list.
- `.gitignore`: `dist/` and `*.tsbuildinfo`. Reason: no CLI writes them.
- `apps/api-gateway/src/main.ts`, `apps/sea-runtime/src/main.ts`: `NodeAdapter` bootstrap. Reason: no flag for the adapter; REQ-STACK-04 forbids Express.
- Health controller `@Get()` body, `libs/shared-core/src/index.ts`. Reason: generators create empty classes.
- Zod server config, config module provider, `app.module.ts` provider move. Reason: generators create no bodies.
- `apps/sea-runtime` standalone bootstrap, and removal of its HTTP files. Reason: no CLI writes a standalone bootstrap or removes generated files.
- Deleted generated Vitest configs, app `AGENTS.md` files and app `README.md` files. Reason: forbidden in this slice; READMEs break the metadata chain.

### 1c ([page](POC-01c-Result.md#manual-edits-no-cli-generated-them))

- `tools/scripts/compile-sea.ts`: generic SEA assembler. Reason: no CLI generates a SEA build script.
- `pnpm-workspace.yaml`: `tools` removed from `packages`. Reason: no CLI edits the list.
- `.gitignore`: `/artifacts`. Reason: no CLI writes it.
- `apps/sea-runtime/package.json`: `nx.targets` for build and package, and `api-gateway` dependency. Reason: no CLI writes Nx targets for this layout.
- `tools/rspack/nest.config.ts`: shared Nest rspack config. Reason: no CLI creates it.
- `apps/*/nest-cli.json`: `builder` set to `rspack`. Reason: no CLI sets it.
- `apps/sea-runtime` supervisor body and runtime module providers. Reason: generators create empty classes.

### 1d (page)

- `apps/web-angular`: test no-op script; deleted `tsconfig.spec.json`; `.postcssrc.json` (Tailwind PostCSS, manual per the Tailwind guide); `styles.css` theme; `index.html` splash and theme script; route, shell, page and guard bodies; `angular.json` proxy option; `proxy.conf.json`. Reason: `ng new` gives stubs, and `ng add` writes version ranges.
- `pnpm-workspace.yaml`: `allowBuilds` entries. Reason: pnpm build-script trust decisions.
- `tools/scripts/compile-sea.ts`: classification of service and web bundle. Reason: decision 17.
- `apps/web-angular/README.md` deleted. Reason: a generated README without a `toon-meta` block breaks the metadata chain.

### 1e

- `apps/desktop/src-tauri/tauri.conf.json`: `identifier` changed from `com.tauri.dev` to `com.example.lansolution.desktop` (PLACEHOLDER). Reason: `tauri init` has no identifier flag, and `tauri build` refuses `com.tauri.dev`.
- `nx.json`: `targetDefaults` (`test` depends on `build`, `package` depends on `test`). Reason: no CLI edits `targetDefaults`.
- `apps/sea-runtime/package.json` and `apps/desktop/package.json`: project-level `dependsOn` lists `test` explicitly. Reason: a project-level `dependsOn` replaces the `targetDefaults` list.
- `package.json`: root `securityCheck` script and `test` script. Reason: no CLI writes a security gate or a filter adapter call.
- `tools/scripts/test-filter.ts`: new file. Reason: no CLI generates it.

## Delivery and backlog scope

The backlog pages of slices 1a to 1e were folded into this page and removed. Their tasks are all done except the two items noted under Open items.

| Slice | Delivered | Acceptance criteria of the pitch | OQ cited |
|---|---|---|---|
| 1a Monorepo init | PR #4 (commit `2c815c9`, slices 1a to 1c) | AC-01, AC-22, AC-23, AC-24 | OQ3 (Node line against the pin) |
| 1b Nest apps | PR #4 | AC-13 | none |
| 1c SEA build | PR #4 | none cited by its tasks | none |
| 1d Angular and link | PR #5 | AC-13 | Decision Log item 17 (settled by the classification rule below) |
| 1e Hardening and desktop skeleton | PR #6 | AC-01, AC-02, AC-13, AC-19, AC-22, AC-32, AC-33, AC-34 | OQ4 (OS targets follow Tauri 2, decided, human decision 15) |

Three backlog items were never ticked: the Tauri 2 supported-operating-systems check (the saved prerequisites page gives no WebView2 minimum), the Linux `libatomic.so.1` decision from 1c (closed by POC-2 slice 2g: install `libatomic1`; see the [POC-2 result](POC-02-Result.md)), and the 1c clause "invalidate the build when a registered service is added or changed" moved to POC-2 and was proved there (REQ-BUILD-04).

The pnpm trust policy in `pnpm-workspace.yaml` (commit `124ebc6`) declares `allowBuilds: true` for `@parcel/watcher`, `esbuild`, `lmdb`, `msgpackr-extract` and `nx`, and `allowBuilds: false` for `@nestjs/core`. `minimumReleaseAgeExclude` and `auditConfig.ignoreCves` are empty. The `securityCheck` of 1e runs `pnpm audit --audit-level=high` and fails closed.

---

## Slice findings 1a, 1b and 1d

The slice pages 1a, 1b and 1d were folded into this section and removed. The version table, the deviations D1 to D5 and the open items above already hold their pins and decisions. Slice 1c keeps its own page.

### 1a Monorepo init

- pnpm 12.16.1 workspace with a catalog, exact pins (`savePrefix: ''`), `minimumReleaseAge` 1440, `strictDepBuilds` and a committed `pnpm-lock.yaml`. Nx 24.0.2 is local only with no Nx Cloud key in `nx.json`. `engines.node` is `>=26.13.0 <27`. The Node v26 schedule (read 2026-10-31 from the Node release schedule): LTS from 2026-10-28, maintenance 2027-10-20, end 2029-04-30, codename Lithium. This answers OQ3 only for the Node line.
- `pnpm add --save-catalog` did not update an existing catalog entry: the stale `nx: 24.0.3` line was deleted by hand and the next `pnpm add -w -D -E --save-catalog nx@24.0.2` wrote the new one. Nx 24.0.3 was blocked by `minimumReleaseAge` (published 2026-10-30T20:41Z, checked 2026-10-31T17:09Z). `npm view @tauri-apps/cli@2.12.5` fails (D4).
- Nx infers the root `package.json` as project `lan-solution-template`, so a root script that calls `nx run-many -t <op>` without a filter would call itself. The root scripts pass `--exclude=lan-solution-template`. With zero projects `nx run-many` exits 0 with `0 tasks`, and the scripts then print `<op>: not defined for this package` even when a project exists.
- REQ-REF-01 reference points: from `nest-base`, reuse the observable test pipeline idea (reject its unit and isolated integration suites), keep the namespaced typed configuration with one Zod validation and an immutable singleton (a later POC), and adopt the `scripts/bump` naming only (`bumpDependencies` and `test:doctor` stay TBD, REQ-DEPS-01). From `fullstack-base`, adopt the root script composition and the `catalog:` style with `savePrefix: ''`; reject `test:unit` and its `test:e2e` meaning; its doctor (`.ncurc.json`) is reference only and not installed.

### 1b Nest apps

- `apps/api-gateway` and `apps/sea-runtime` were generated with `@nestjs/cli@12.0.11 new` (flags `--directory`, `-p pnpm`, `-g`, `-s`, `-t`, `--no-observe`; no flag disables Express). `libs/shared-core` came from `pnpm init` and `tsc --init`. Express and `@nestjs/platform-express` were removed; `api-gateway` uses `NodeAdapter` from `@nestjs/platform-node@12.3.2`. `pnpm nx build` exits 0 for the three projects and no app imports another. No `^`, `~`, `express` or `fastify` remains in the manifests checked.
- `GET /health` returned 200 `{"status":"ok"}` in dev (`nest generate controller health --no-spec --flat`); `GET /` keeps the generated `Hello World!`. The dev ports were free after the processes were killed.
- `sea-runtime` is a standalone application context (`NestFactory.createApplicationContext(RuntimeModule)`, REQ-RUNTIME-02 moved here from POC-2). It has no HTTP listener, no config and no `@nestjs/platform-node`. Outside a SEA it exits 0 after init, because nothing keeps the event loop alive.
- Apps read no environment variable and no file (`rg 'process\.env|process\.argv|dotenv|@nestjs/config|readFileSync'` over `apps/*/src` printed nothing). Each app validates a Zod schema once, freezes it and injects it by the `SERVER_CONFIG` token; `api-gateway` defaults to `127.0.0.1:3000`. Later persistence work replaced this configuration.
- TypeScript 6.0.3 (D3) is the newest 6.x line already requested by `@nestjs/cli` schematics (`^6.0.2`), older than 24 h, and avoids the 7 major.
- `vitest`, `vite`, `@vitest/coverage-v8`, `supertest`, `@types/supertest` and `@nestjs/testing` stay as devDependencies, because `tsconfig.json` lists `vitest/globals` in `types`. The configs and specs are gone and `test` is the no-op message. `@nestjs/mau` came from `nest new`; what it does is not verified.
- pnpm quirks seen: `npm view` fails with `EBADDEVENGINES` because the root `devEngines.packageManager` is pnpm (use `pnpm view`); `pnpm pkg delete 'scripts.test:watch'` needs the bracket path `'scripts["test:watch"]'`. Two orphan `nest start --watch` processes (parent PID 1) were found before the checks and killed; their origin is not verified.
- Not verified: Nest, Oxlint, Vitest and Prettier on Node 26 beyond the dev runs, the `pnpm nx build` cache across machines, the `lint` and `format` scripts (the generated lint script targets a `test/` folder that does not exist), and that the CLI 12.0.11 generates correctly for core 12.3.2 beyond the dev run.

### 1d Angular and link

- `web-angular` came from `ng new`: Tailwind with a manual `.postcssrc.json` (`ng add` writes ranges), light and dark themes selected by `data-theme`, a splash removed by `provideAppInitializer`, lazy public and private routes, and a guard and session signal that are PLACEHOLDER code until POC-7. Dev: `/api` is proxied to `127.0.0.1:3000` through `proxy.conf.json` with no path rewrite; `/health` on port 4200 is not proxied and returns the Angular index.
- At 1d the binary passed `--web-root` to `api-gateway` and extracted the web bundle to `lan-web-tree/<hash>` under the OS temp directory (it survived `SIGTERM`). POC-2 replaced this with the web bundle sent over IPC (see [ADR-002](../architecture/adr/ADR-002-single-sea-portability.md)).
- Classification in `tools/scripts/compile-sea.ts`: a workspace dependency of `sea-runtime` with `dist/main.js` is a service; one with Angular browser output that contains `index.html` is the web bundle (at most one; zero is allowed); any other output is an error that names the project. This settled decision 17, open item 2. The web bundle was 8 files, 252200 bytes (`apps/web-angular/dist/web-angular/browser`). Build order observed: `web-angular:build`, `api-gateway:build`, `sea-runtime:build`, `sea-runtime:package`.
- The SPA serving spike (page removed; its decision is 17 in the roadmap, replaced by POC-1f) found that `ServeStaticModule` from `@nestjs/serve-static` 12.1.1 runs under `NodeAdapter` through its `NodeLoader` path, and that an `AppController` on `/` shadows the index. The SEA embedded a 21-file tree as assets `web/<path>` plus a manifest of sha256 hashes; extraction to a versioned temp cache took 7 ms, reuse with the hash check 3 ms, and the asset delta was 2,002,752 bytes for a 2,000,000-byte asset. On macOS the SEA needs an ad-hoc signature (`codesign --sign -`) or the binary is killed at start. `useVfs` and `vfsArchive` were not evaluated.
- Nx cache (REQ-BUILD-05): re-run with unchanged inputs is a `web-angular:build` cache hit; one string changed in `about.html` is a miss; reverting it is a hit again. `package` has no cache and always runs. Three unchanged `package` runs gave three binary hashes (`84ce2f21`, `4ebedcbf`, `5d720d08`), so the binary hash is weak evidence. Chunk names are content hashes (for example `main-IYRPS55C.js`) and are not stable names.
- Sizes (one run each, macOS arm64): binary 148126432 bytes; the spike dummy tree removed was 66182 bytes; net change in the asset total +186018.
- Packaged run under `env -i PATH=/usr/bin:/bin` (no `node` on the path): `/` 200 with the index, JS chunks 200 `text/javascript`, `/dashboard` 200 with the index (unknown paths fall back to the index; POC-4 owns the 404 rule), `/health` 200, `SIGTERM` left no process and port 3000 free. `pnpm install` added peer suffixes (`jiti`, `sass`, `sass-embedded`) to the `vite` and `vitest` lockfile entries; the unmet `@emnapi/core` and `@emnapi/runtime` peer warning through the Tailwind wasm dependencies was not investigated.
- Audit fix (commit `d68f349`): `pnpm audit` went from 43 advisories (14 high, 21 moderate, 8 low) to 0. `pnpm audit --fix` wrote overrides to `pnpm-workspace.yaml` for `minimatch@<11.0.1` (11.0.1), `qs@>=6.7.0 <=6.16.0` (6.16.1), `tmp@<0.2.7` (0.2.7), `undici@>=4.0.0 <6.29.1` (6.29.1) and `undici@>=7.0.0 <7.30.1` (7.30.1), each with its GHSA ids in a comment by hand. A narrower `undici` override left high advisories open. Remove each override once the parent ships a fix; `auditConfig.ignoreCves` stays empty. A fresh clone of `d68f349` passed `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm package` and `pnpm audit --audit-level=high` (exit 0). Whether the overrides are still needed is not verified.
- Browser check (throwaway Playwright 1.64.1 script, headless Chromium 156.0.8078.4, viewport 1280x800, outside the repo): against the packaged binary there were 0 console errors, 0 page errors, 0 failed requests and no 4xx or 5xx. The splash is in the raw HTML and gone when the page is ready. Headings `Welcome`, `About`, `Dashboard` and `Settings` rendered. A direct load of `/dashboard` or `/settings` redirects to `/`; Enter on `/` opens `/dashboard`; the session is in memory only, so a reload returns to `/`. The theme toggle sets `data-theme` to `dark` (body background from `rgb(248, 250, 252)` to `rgb(11, 18, 32)`) and persists in `localStorage`. The toggle label can lag a click by a few ms (not investigated).
- Dev server run (`ng serve` on `127.0.0.1:4200`, gateway dev build on 3000): the same flow had 0 errors. `/api/health` and `/api/x` returned the Nest 404 JSON body, so the proxy reaches the gateway. The dev server loads 8 JS requests on first load against 2 packaged, and 11 unique JS files in the whole flow against 5 packaged. `[vite]` and development-mode console messages appear in dev only.
- Not verified: phone width, keyboard and focus, Lighthouse, Firefox, WebKit, Windows and Linux browsers, the splash look, hot reload, the Tauri bundle part of REQ-BUILD-05 (checked in 1e), and the Angular dev server script name. `api-gateway` exposed `/health` only; REQ-NET-01 names no health path (POC-2 later moved it to `/api/health`). Turning the browser check into an app test belongs to a later REQ-TEST slice.

---

## Deviations

- **D1. Nx 24.0.2, not 24.0.3.** `minimumReleaseAge: 1440` rejected 24.0.3 (published 2026-10-30T20:41Z) when checked. The protection stays on. Reverse: move the catalog pin after 2026-10-31T20:41Z if wanted. Source: 1a.
- **D2. Angular runtime packages 22.2.4, not 22.2.5.** `@angular/core` runtime packages were pinned to 22.2.4 because 22.2.5 was not in the registry when checked. The CLI and build use 22.2.5. Reverse: pin 22.2.5 when it is in the registry. Decision needed. Source: 1d.
- **D3. TypeScript 6.0.3.** The baseline gives no TypeScript pin. 6.0.3 is the newest 6.x line requested by `@nestjs/cli` schematics, and it avoids the 7.x major. Reverse: human decision or a baseline change. Not verified against the baseline. Source: 1b.
- **D4. `@tauri-apps/cli` 2.12.4 against crate `tauri` 2.12.5.** `@tauri-apps/cli` 2.12.5 is not on npm. Reverse: pin the CLI to 2.12.5 when published, or record a human decision. Not decided. Source: 1a, 1e report.
- **D5. esbuild replaced by rspack for the Nest builds.** Reverse: none planned; reverting needs `esbuild` and `postject` back, removed in 1c. Source: [1c](POC-01c-Result.md#replaced-design).
- **Not version substitutions, but deviations from defaults:**
  - Identifier `com.example.lansolution.desktop` is a PLACEHOLDER. Needs a real value.
  - Crate name `app`, library `app_lib` and authors cannot be set by CLI flags. They are unchanged.
  - `app.security.csp` is `null`. Needs a decision before the security POCs.

## Open items and not verified

- Linux SEA binary needs `libatomic.so.1` at run time. `debian:bookworm-slim` does not ship it. Not resolved in POC-1. Source: [1c](POC-01c-Result.md#not-verified).
- Sidecar is not wired in `apps/desktop`. POC-5 owns it.
- Test filter arguments are translated and printed, but no runner consumes them, because no APP tests exist. Filter selection and the no-match failure in real Jest or Playwright runs are not verified.
- `test:static` runs type checks only. It does not run lint or format. REQ-ECO-03 and REQ-ECO-05 stay open.
- `nx run-many -t package` alone skips `securityCheck`. Only the root chain runs it.
- `apps/api-gateway` and `apps/web-angular` have no APP tests. `test:dynamic` is a no-op in every package.
- The `package` target is never cached, and the SEA binary is not reproducible.
- Unknown paths return the index with 200. POC-4 owns the 404 rule.
- Windows: not verified (no build, no run, no Tauri check).
- Phone width, keyboard and focus, and Lighthouse: not verified (1d).
- Tauri Linux builds: not verified.
- WebView2 minimum version: the saved Tauri 2 prerequisites page gives none (lines 152-155). Minimum not verified.
- Node 26 compatibility of Nest, Angular, Tauri and Zod: not verified.
- The rspack builder does no type check. No `tsc --noEmit` step runs in the build (open decision from 1c).
- Whether `esbuild` leaves the lockfile: open decision.

## Requirements with no pitch task

REQ-REP-05 documentation is this result set. REQ-ECO-05 and REQ-DEPS-01 are not implemented by design: there is no lint or format gate yet, and `bumpDependencies` and `test:doctor` remain TBD.

## Commits

Slice 1e commits on `minor/poc-01e-hardening`:

- `1342cf3` feat: generate Tauri v2 desktop skeleton with pinned CLI and crates
- `3c91445` build: add Nx build and package targets for desktop
- `cf6338d` feat(security): add fail-closed securityCheck root script
- `72ff75f` feat(test): add per-package test:static, test:dynamic and filter adapter
- `a906532` build(nx): model build, test and package order in targetDefaults
- `0151ba3` fix(test): run filter adapter first in root test script
