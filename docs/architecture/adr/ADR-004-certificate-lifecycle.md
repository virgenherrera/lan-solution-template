# ADR-004: Certificate lifecycle: clamp, live renewal, CA warning, orphan key recovery, no automatic CA rotation

- Status: superseded by [ADR-006](ADR-006-http-same-origin-on-the-lan.md) (T18, 2026-12-02): the gateway no longer creates a CA or a leaf, renews nothing and starts no redirect server; `libs/tls` only reads configured files. The text below is the record of the removed design; the files it cites were deleted in `630b70b` and are readable with `git show 630b70b^:<path>`.
- Was: accepted (macOS arm64 only; nothing else was run)
- Date: 2026-11-30
- Relates to: ADR-001 (supervisor and gateway child), ADR-002 (desktop trust step), commit `e421e7f` (the fix this record describes), the Rust audit commit `28cbe7c` before it (no certificate change in it)

## Decision

1. **Clamp.** A leaf's `notAfter` is the earlier of now + 397 days and the CA `notAfter`. A leaf never outlives its CA (`libs/tls/src/issue-leaf.ts`, `issueLeaf`).
2. **Live renewal with a planned restart.** The supervisor runs the certificate check every `supervisor.certCheckIntervalMs` (required, 1 to 86400000). When the check reissues the leaf, the gateway child is replaced by a planned restart: the old child gets the shutdown message, the new child starts, the status line reason is `leaf renewed`. A planned restart does not consume the restart budget (`apps/api-gateway/src/supervisor/supervisor.ts`, `renewChild`; `apps/api-gateway/src/main.ts`, `supervise`).
3. **CA warning.** When the CA expires within 90 days, one line `tls: CA expires on <date> (<n> days left); plan the CA rotation` goes to stderr at boot. The same check runs at each supervisor tick.
4. **Orphan key recovery.** A CA private key without a CA certificate was never trusted by anyone, so a new CA pair replaces it automatically, with the notice `tls: orphan CA private key without a CA certificate: created a new CA pair`. A CA certificate without its private key cannot be recovered and is never replaced: exit 70 with a message that names the file.
5. **Expired CA stops; it is never replaced automatically.** An expired CA exits 70 with `tls: CA expired on <date> (...)`. Every client that trusts the CA would have to trust the new one, and an automatic swap would break them at the next boot without anyone deciding it. The rotation is a manual runbook: the removed rotation runbook.

## Why

Defects confirmed by reading the code on 2026-11-30 (task `odd/tasks/ca-lifecycle-and-rust-audit.md`, S5), and what closes each one:

| Defect | Where | Closed by | Tests (`tests/api-gateway/src/gateway.e2e.test.ts`) |
|---|---|---|---|
| D1: the leaf `notAfter` was now + 397 days with no clamp, so a leaf could outlive its CA | `issue-leaf.ts`, `issueLeaf` | decision 1 | a leaf issued when the CA has 20 days left ends with the CA and the next boot keeps its bytes |
| D2: `ensureCerts` ran only at supervisor boot; after about 397 days of uptime the gateway served an expired leaf | `main.ts`, `certs.ts` | decision 2 | a leaf that turns near expiry while the supervisor runs is reissued by a planned restart that does not use the restart budget; an expired leaf under a live CA is reissued and the new leaf verifies against the CA |
| D3: an expired CA stopped the product at boot and nothing warned before the expiry | `certs.ts`, `ensureCerts` | decisions 3 and 5 | an expired CA exits 70, names its expiry date and file, and never listens; a CA expiring in less than 90 days boots and warns on stderr with its expiry date and the days left |
| D4: the CA key was written before the CA certificate; a crash between the two left a key with no certificate, which the code reported as a manual repair; a certificate with no key had no clear error | `certs.ts`, `ensureCerts` | decision 4 | an orphan CA private key is recovered: a new CA pair is created, logged, and the gateway reaches running; an orphan CA certificate without its private key exits 70 and names the missing file as unrecoverable |
| D5: expiry, near-expiry, key mismatch and half-written states had no test | tests | the test set itself, built with the lib before the binary starts | an expired leaf under a live CA is reissued and the new leaf verifies against the CA; a leaf expiring in less than 30 days is reissued; a leaf whose key does not match its certificate is reissued with a matching key; supervisor.certCheckIntervalMs (missing, a string, zero, a fraction) exits 78 and names the field |

Observed failing before the fix: the implementing agent ran each new test against the base code (with only the new config key added) on 2026-11-30 and reported these results; the run output was not written to the repository, so they are reported, not reproducible from the repo history: CA expiring within 90 days, no warning on stderr; orphan CA private key, boot stops with "CA incomplete" and no certificate is created; orphan CA certificate, the message lacks "cannot be recovered"; a leaf issued with 20 days of CA life left, notAfter in 2028 against a CA notAfter in 2026 (D1); live renewal, no "leaf renewed" restart within 60 s (D2); `certCheckIntervalMs`, a missing key still boots and a wrong type names "Unrecognized key" instead of the field. The tests for an expired CA, an expired leaf, a leaf near expiry and a mismatched key already passed on the base code and stay as regression guards. The green result is recorded: the SQLite suite passed 91 of 91 at commit `e421e7f` and passes 96 of 96 after `2b96c7b` (see [e2e-strategy.md](../../testing/e2e-strategy.md)).

## Risks

- A leaf issued late in the CA life ends with the CA. It is not renewed for the 30-day window (`needsReissue` exempts a leaf whose `notAfter` equals the CA `notAfter`), so the only early signal is the 90-day CA warning.
- The check reads the CA private key on every tick (`ensureCerts` opens `ca.key` each time), while the gateway child never opens it. The key is on disk with mode 0600 in the supervisor's base directory.
- A failed check (for example an expired CA during a run) is logged and the supervisor keeps running; the child keeps serving the old leaf until it expires. No test covers this.
- A planned restart closes the old child's open connections. The effect on a client in the middle of a request is not measured.

## When to revisit

- A client or operating system needs a different trust path, or the rotation must happen without the operator (then decision 5 changes, with a client re-trust plan).
- The leaf lifetime policy changes (397 days is the current value; public CAs use shorter lifetimes).
- The periodic check should stop the supervisor on an expired CA instead of logging the error.
- Reading the CA key on every tick becomes unacceptable: cache the key, or check the file modification time first.

## Not verified

- The periodic check error path: a failed tick is logged as `supervisor: certificate check failed: <message>` and the supervisor keeps running (code only; no test).
- A CA that expires while the supervisor runs: the 90-day warning on later ticks (only the boot warning is tested).
- The timer does not keep a stopping supervisor alive: `finish` clears the interval (code only; no test).
- A leaf renewed while a child is still starting: the code renews it after `ready` (`pendingReason`); no test.
- The kill of a planned-restart child that ignores the shutdown message after `stopGraceMs` (code only; no test).
- The rotation sequence as a whole (stop, move both CA files, start, re-trust): the create-from-empty path is tested by the first-boot test; the leaf reissue against the new CA is code only. See the runbook.
- PostgreSQL: the pg suite was not re-run after `e421e7f`, and no pg test covers the lifecycle. The pg config example carries the new key.
- Desktop: the desktop suite passes with the new key (10 of 10); no desktop test covers the certificate lifecycle.
- Linux and Windows; the keychain effect of the trust command (`-p ssl`).
