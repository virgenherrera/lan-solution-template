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
