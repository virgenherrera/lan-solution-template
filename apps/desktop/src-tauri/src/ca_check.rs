// Validation of the CA certificate before the tray may trust it (docs/architecture/adr/ADR-002-desktop-csp-and-sidecar.md).
// Reads only the certificate file, through a descriptor opened with O_NOFOLLOW. Never opens ca.key. Refuses symlinks,
// files over 64 KiB, anything containing a private key block, files that are not exactly one PEM certificate block
// (trailing or leading data included), and certificates that are not CA certificates. The bytes handed to the trust
// step are re-encoded from the validated DER, never the raw file.

use sha2::{Digest, Sha256};
use std::io::Read;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

pub const MAX_BYTES: u64 = 64 * 1024;

pub struct Checked {
    pub sha256: String,
    pub bytes: Vec<u8>,
}

pub fn check(path: &Path) -> Result<Checked, String> {
    let meta = std::fs::symlink_metadata(path).map_err(|e| format!("cannot stat CA file: {e}"))?;
    if meta.file_type().is_symlink() {
        return Err("refused: CA file is a symlink".into());
    }
    if !meta.is_file() {
        return Err("refused: CA path is not a regular file".into());
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .map_err(|e| format!("cannot open CA file: {e}"))?;
    let opened = file.metadata().map_err(|e| format!("cannot stat CA file: {e}"))?;
    if !opened.is_file() {
        return Err("refused: CA path is not a regular file".into());
    }
    if opened.len() > MAX_BYTES {
        return Err("refused: CA file is larger than 64 KiB".into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot read CA file: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("refused: CA file is larger than 64 KiB".into());
    }
    if contains(&bytes, b"PRIVATE KEY-----") {
        return Err("refused: file contains a private key block".into());
    }
    let (rest, pem) = x509_parser::pem::parse_x509_pem(&bytes)
        .map_err(|_| "refused: file is not a PEM certificate".to_string())?;
    if !bytes.trim_ascii_start().starts_with(b"-----BEGIN ") || !rest.iter().all(u8::is_ascii_whitespace) {
        return Err("refused: file must hold exactly one PEM certificate block and nothing else".into());
    }
    if pem.label != "CERTIFICATE" {
        return Err("refused: PEM block is not a certificate".into());
    }
    let (_, cert) = x509_parser::parse_x509_certificate(&pem.contents)
        .map_err(|_| "refused: certificate does not parse".to_string())?;
    let is_ca = matches!(cert.basic_constraints(), Ok(Some(ext)) if ext.value.ca);
    if !is_ca {
        return Err("refused: certificate is not a CA (basicConstraints CA=false or absent)".into());
    }
    let digest = Sha256::digest(&pem.contents);
    let sha256 = digest.iter().map(|b| format!("{b:02x}")).collect::<String>();
    Ok(Checked {
        sha256,
        bytes: encode_pem(&pem.contents),
    })
}

// Hidden CLI: `lan-desktop --check-ca <path>`. Prints one JSON line; 0 = accepted, 1 = refused.
pub fn run_cli(path: &str) -> i32 {
    match check(Path::new(path)) {
        Ok(checked) => {
            println!("{}", serde_json::json!({ "ok": true, "sha256": checked.sha256 }));
            0
        }
        Err(reason) => {
            println!("{}", serde_json::json!({ "ok": false, "reason": reason }));
            1
        }
    }
}

// PEM text for a DER certificate: base64 in 64-column lines (RFC 7468).
fn encode_pem(der: &[u8]) -> Vec<u8> {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut base64 = Vec::with_capacity(der.len() * 4 / 3 + 4);
    for chunk in der.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= chunk.len() {
                base64.push(ALPHABET[((n >> (18 - 6 * i)) & 63) as usize]);
            } else {
                base64.push(b'=');
            }
        }
    }
    let mut out = b"-----BEGIN CERTIFICATE-----\n".to_vec();
    for line in base64.chunks(64) {
        out.extend_from_slice(line);
        out.push(b'\n');
    }
    out.extend_from_slice(b"-----END CERTIFICATE-----\n");
    out
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|window| window == needle)
}
