# I1 pinned https evidence

Question: can Rust code (the crates a Tauri app would use) complete https to a LAN address accepting exactly one self-signed server public key, and refuse everything else, without the OS trust store and without disabling verification?

Scope: spike in `tools/spikes/i1-pinned-https/`. Not product code. Plain Rust CLI, not a Tauri window (`odd/tasks/native-clients.md` L9). Everything not listed below is "not verified".

## Verdict

PASS on macOS arm64, one machine (client and server on the same Mac, connecting to its LAN IP `192.168.1.9` on `en0`, not loopback). All 8 rows below behave as expected, including the negative controls (wrong pin, no pin, different key on the same address). Fallback route of I1 (own Rust code, reqwest `use_preconfigured_tls` with a custom `ServerCertVerifier`) works; the official `tauri-plugin-http` was not run (L8 documents from its source that it has no pin).

## Command

```
bash tools/spikes/i1-pinned-https/run.sh
```

Exit `0` and last line `I1 RESULT PASS`. It makes two key pairs in a `mktemp -d` directory, builds the client with `CARGO_TARGET_DIR` in another `mktemp -d` directory, runs the matrix, and deletes both on exit (trap). Port is random in 20000-39999; keys and pins differ per run.

## Matrix (as observed)

Server: `Bun.serve` TLS on `0.0.0.0`, client URL `https://192.168.1.9:<port>`. Certificates carry only a DNS SAN (`i1-a.invalid` / `i1-b.invalid`), no IP SAN.

```
R1  | ok 200                                    | ok 200 13B       | PASS
R2  | ok 5242880B                               | ok 200 5242880B  | PASS
R3  | refused (pin mismatch)                    | refused exit=1   | PASS
R4  | refused (default roots)                   | refused exit=1   | PASS
R5  | refused (server B, client pins A)         | refused exit=1   | PASS
R5c | ok 200 (control: pin B on server B)       | ok 200 13B       | PASS
R6  | ok 200 (pin of A, upper case with colons) | ok 200 13B       | PASS
R7  | refused (malformed pin, exit 1, no panic) | refused exit=1   | PASS
```

- R1 right pin, `/ping`. R2 right pin, `/big`, 5242880 bytes received.
- R3 pin of B against server A: error `pin mismatch: server key sha256 <A>`.
- R4 no pin, default roots: `invalid peer certificate: UnknownIssuer`.
- R5 server restarted with pair B on the same address, client pins A: `pin mismatch: server key sha256 <B>`. R5c is the positive control for the restarted server (pin B passes), so the refusal is the pin, not a dead server.
- R6 not in the original brief: pin accepted in upper case with `:` separators (client normalizes).
- R7 `--pin not-a-pin`: `malformed --pin: expected 64 hex digits ...`, exit 1, stderr has no panic text.
- Each client run prints one JSON line `{bytes, error, ok, status}` (keys sorted by `serde_json`) and exits 0 or 1.

## How the pin works

`tools/spikes/i1-pinned-https/client/src/main.rs`: `PinVerifier` implements `ServerCertVerifier`.

- `verify_server_cert`: sha256 of the end-entity SubjectPublicKeyInfo (parsed with `x509-parser`) must equal the pin; server name, chain, validity and trust store are not consulted.
- `verify_tls12_signature`, `verify_tls13_signature`, `supported_verify_schemes`: delegated to the `aws_lc_rs` provider (`rustls::crypto::verify_tls1{2,3}_signature` with its `signature_verification_algorithms`). The handshake signature is therefore verified against the pinned key.
- Installed with `ClientConfig::builder_with_provider(..).dangerous().with_custom_certificate_verifier(..)` and `reqwest::ClientBuilder::use_preconfigured_tls(config)`. Verification is not disabled; it is replaced for this client only.
- No pin: plain `reqwest::Client::builder()`; reqwest feature `rustls` verifies through `rustls-platform-verifier` (the OS verifier). It only reads the OS trust; nothing was added to the keychain or trust store.
- Not used: `rustls-pin` 0.1.2. The custom verifier is about 60 lines and the brief requires delegating signatures to the real provider; an extra crate adds a dependency to audit without removing code. Its maintenance and rustls compatibility were not evaluated.

The pinned certificates were first leaves issued by a throwaway CA per pair (`libs/tls` `createCa` / `issueLeaf`, removed from the tree by T18; `make-keys.ts` now makes two independent self-signed pairs with the test helper `tests/api-gateway/src/self-signed.ts`); the CA is never written or sent, so the server key is not a literal self-signed (issuer = subject) certificate. The pin and the verifier look only at the leaf SPKI, so this does not change what the probe shows. A literal self-signed certificate is not verified.

## Environment (measured)

- OS: macOS, `uname -m` = `arm64`, Darwin 27.2.0 (session environment).
- `cargo 1.94.1`, `rustc 1.94.1`, `bun 1.4.5`.
- Crates (exact in `tools/spikes/i1-pinned-https/client/Cargo.toml`, resolved in `Cargo.lock`): `reqwest =0.13.5` (default features off, `rustls`), `rustls =0.23.47` (`aws_lc_rs`, `std`, `tls12`), `sha2 =0.10.9`, `x509-parser =0.18.1`, `tokio =1.54.1`, `serde_json =1.0.154`.
- Transitive from `Cargo.lock`: `rustls-webpki 0.103.17`, `rustls-platform-verifier 0.7.1`, `aws-lc-rs 1.19.0`, `aws-lc-sys 0.47.0`, `hyper-rustls 0.27.10`, `tokio-rustls 0.26.6`.
- Client binary: 2342880 bytes (`--release`, `opt-level = "z"`, `lto`, `strip`).
- Disk: `df -h /` before and after the run, both `Used 13Gi`, `Avail 38Gi`; iused 401M to 398M. Build output and keys are deleted by the script.

## Not verified

- Any OS or CPU other than macOS arm64 (Linux, Windows, Intel Mac).
- Android, including the emulator (I4).
- A second physical device or a separate machine as client; the client ran on the server's own Mac, though against its LAN IP.
- WebSocket (`wss`) with the same verifier.
- The Tauri command wrapper and IPC (bytes through `tauri::ipc::Response` or a channel); that is I3.
- The official `tauri-plugin-http`: not run; L8 only from its source.
- HTTP/2, ALPN, certificate rotation, expiry behaviour, a literal self-signed certificate.
- Behaviour with a server that has other key types (only the `libs/tls` default key type was tested).
