# Gateway runtime contracts

Facts the gateway code no longer carries as comments. Each section is pinned by `tests/api-gateway`.

## Child read-only schema gate

The gateway child never creates or changes the database. A missing, unmigrated, newer or checksum-mismatched database makes it fail with a `DatabaseError` (exit 70) before it listens. Only the supervisor creates the data directories and migrates.

## SQLite writer serialization

SQLite has no cross-process lock here. `BEGIN IMMEDIATE` plus `busy_timeout` serialize writers, and the migrator re-checks the history after taking the write lock.

## Planned restart budget

A planned restart (certificate renewed) is not a failure and does not consume the restart budget.

## PostgreSQL connection discard

A PostgreSQL connection is discarded unless the error carries a SQLSTATE: socket-level errors leave the client unusable.

## Exit-code contract

| Exit | Meaning |
| --- | --- |
| 0 | clean shutdown |
| 78 | configuration error (`config:` prefix) |
| 70 | database, TLS or any other boot failure (`db:`, `tls:`, `gateway:` prefixes) |

## HTTP input rules

- `/api/health`: only the exact query value `1` requests the database probe; any other value answers liveness only.
- `/api/vectors`: `q` is a comma list of decimals and `k` is digits only, from 1 to `MAX_K`. The finite and non-zero check runs on the float32 values, because a finite double can overflow float32 or underflow to zero.
- Static root: the raw path is checked before decoding; the decoded path must contain no NUL and no dot segments.

## Static asset serving

- `If-None-Match` follows RFC 9110: `*` or a list, weak comparison. A request that does not match falls through to Nest's default 404.
- A build-hashed name is 8 characters containing a digit or an upper-case letter. `ALWAYS_REVALIDATE` assets are never immutable, because the service worker update check depends on them.
- `ServeBlobModule.register()` returns the module only when embedded assets exist. `--asset=<dir>` names each blob by its path with the first segment dropped; only `blob.name` and `blob.size` are read, with no filesystem access.

## Supervisor

- stdout carries only status JSON lines; logs go to stderr.
- Under `bun run` the execPath is bun, so the script path comes first; the compiled binary takes the role flag directly (R8, ADR-001).
- The supervisor resolves 75 when the restart budget is exhausted and 0 on a requested stop.
- The certificate check runs every `supervisor.certCheckIntervalMs`. A changed leaf triggers a planned restart: the old child receives the shutdown message, the next child starts after it exits, and the budget is untouched. Check failures are logged and never stop the supervisor.
- A synchronous spawn failure takes the same path as an asynchronous `error` before `exit`. A closed IPC channel is ended by the kill or grace timer. `ESRCH` on a group kill means the group is already gone.
- A leaf renewed during child startup may have been loaded in its old form, so the ready handler re-checks.

## Restart policy and message schemas

- Supervisor timing values that tests must shrink come from `config.supervisor`; the two fixed ones live in `restart-policy.ts`.
- Backoff is `min(base * 2^n, 30000)` ms, spread by +-20 %, with `random` in [0, 1). The restart budget is a sliding window of restart timestamps; a stable run clears it.
- argv: three shapes are accepted; anything else is the usage error (exit 2), decided by `CommandRouter`.
- IPC: messages between supervisor and child that do not match the schema are ignored by the receiver. The only stdin command (after `JSON.parse`) is `shutdown`.

## Disk-served extension assets

- `DiskAssetSource` serves `<baseDir>/plugins` under `/plugins/` and reads the directory on every request, so a directory created after the binary was built is served.
- It answers "not found" for a URL outside the prefix, a trailing-slash path, a missing directory, a directory (no listing) and any file whose real path after symlink resolution lies outside the directory.
- A `/plugins/*` URL never falls back to the SPA index: a missing extension asset is a 404.
- Embedded assets are stable objects, so their ETag is computed once; disk assets are read per request.
