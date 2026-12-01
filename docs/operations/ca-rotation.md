# CA rotation runbook

[Home](../../README.md) | [Docs](../README.md) | [ADR-004](../architecture/adr/ADR-004-certificate-lifecycle.md) | [Overview, TLS](../architecture/overview.md)

Use this when the private CA has expired, or must be replaced before it expires. The gateway never does this by itself: every client that trusts the old CA would have to trust the new one, so the rotation is a decision of the operator ([ADR-004](../architecture/adr/ADR-004-certificate-lifecycle.md), decision 5).

Each step names the command or test that shows it. Steps with no repository command or test are marked **not verified**.

## 1. Know the state

- A CA expiring within 90 days prints on stderr at boot: `tls: CA expires on <date> (<n> days left); plan the CA rotation`. Test: `a CA expiring in less than 90 days boots and warns on stderr with its expiry date and the days left`.
- An expired CA stops the boot with exit 70: `tls: CA expired on <date> (...); it is never replaced automatically: move ca.crt and ca.key out of <base>/certs to create a new CA, then trust the new one`. Test: `an expired CA exits 70, names its expiry date and file, and never listens`.
- Read the expiry date of the CA certificate with the project's own `node`:

```bash
node -e "const {X509Certificate}=require('node:crypto');const c=new X509Certificate(require('node:fs').readFileSync(process.argv[1]));console.log(c.validTo)" <base>/certs/ca.crt
```

  Measured on 2026-11-30 with `apps/api-gateway/certs/ca.crt`: it printed `Nov 28 17:20:21 2036 GMT`, exit 0.

`<base>` is the directory of the binary when compiled, and the current directory under `bun run` (for `api-gateway:serve`, `apps/api-gateway`). See [overview.md](../architecture/overview.md), Base dir rule.

## 2. Stop the app

Stop the supervisor: send SIGTERM, press Ctrl-C, or close its stdin. It sends the shutdown to the child, prints `stopped` on stdout and exits 0. Tests: `stdin shutdown exits 0, reports stopped, closes the port and ends the child` and `stdin EOF exits 0, reports stopped, closes the port and ends the child`. Do not swap files while it runs.

## 3. Move both CA files out

Move `ca.crt` and `ca.key` out of `<base>/certs` together. Keep them: they are the old trust anchor.

```bash
mkdir -p <base>/certs-retired && mv <base>/certs/ca.crt <base>/certs/ca.key <base>/certs-retired/
```

- Move both files. One alone is an error: a certificate without its key exits 70 and is never replaced (`an orphan CA certificate without its private key exits 70 and names the missing file as unrecoverable`). A key without its certificate is recovered on the next boot with a new pair (`an orphan CA private key is recovered...`).
- Leave `leaf.crt` and `leaf.key` where they are. The next boot finds that the leaf is not issued by the new CA and reissues it. The reissue is code only (`leafIsUsable` in `libs/tls/src/leaf-policy.ts`); **not verified** by a test.

## 4. Start: a new CA and a new leaf

Create the material without starting the listeners:

```bash
./api-gateway --generate-certs    # compiled binary, run from its directory (base = that directory)
```

It prints one JSON line with `caSha256`, `caCertPath` and `trustCommandMacos`, and exits 0. Test: `--generate-certs prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database`. The create-from-empty path is also the first-boot test `first boot creates data, logs and certs with mode 0700 and the database file, and never config`.

Then start the app: `./api-gateway` for the compiled binary, or `pnpm nx run api-gateway:serve` for development. Keep stdin open when you run it by hand.

## 5. Re-trust the new CA on each client

- macOS, this machine: run the `trustCommandMacos` value printed in step 4 (it is `security add-trusted-cert -r trustRoot -p ssl -k "$HOME/Library/Keychains/login.keychain-db" '<caCertPath>'`). The repository tests the quoting of the path (`--generate-certs prints a trust command whose quoted CA path survives a shell round trip`); the effect of `-p ssl` in the keychain is **not verified**.
- The gateway never runs this command. The desktop tray item Trust CA runs its own `security add-trusted-cert` call (**not verified**).
- Every other client (another machine, a browser profile, a phone, `NODE_EXTRA_CA_CERTS`): import the new `ca.crt` the same way. **Not verified**: no repository step runs any of them.

## 6. Remove the old trust entry

Both CAs have the common name `LAN Solution Private CA`, so remove the old one by its SHA-256 fingerprint, not by name. The old fingerprint is the `caSha256` printed by an earlier `--generate-certs` run (or hash the retired `ca.crt`). On macOS, Keychain Access shows the SHA-256 of each certificate. **Not verified**: no repository command or test removes a trust entry, and the keychain step was not run.

## What each client sees meanwhile

| Client state | What happens | Evidence |
|---|---|---|
| Trusts only the old CA, after step 4 | HTTPS to the gateway fails certificate verification: the leaf is signed by the new CA | A client that does not trust the CA is refused: `HTTPS without the CA is refused` (the test client, not a browser) |
| Trusts the new CA (step 5) | HTTPS answers 200 | `HTTPS /api/health answers 200 verified against the generated CA` (the test client only) |
| Running app during steps 2-4 | No client is served: the app is stopped before the files move | step 2 tests |
| Running supervisor whose CA expires | Each check logs `certificate check failed` and the supervisor keeps running; the leaf expires with the CA | **not verified** (no test) |

The error text a real browser or system client shows is **not verified**.
