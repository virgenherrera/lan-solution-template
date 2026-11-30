// Validation of the CA certificate before the tray may trust it (docs/architecture/adr/ADR-002-desktop-csp-and-sidecar.md).
// Reads only the certificate file. Never opens ca.key. Refuses symlinks, files over 64 KiB,
// anything containing a private key block, and certificates that are not CA certificates.

use sha2::{Digest, Sha256};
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
    if meta.len() > MAX_BYTES {
        return Err("refused: CA file is larger than 64 KiB".into());
    }
    let bytes = std::fs::read(path).map_err(|e| format!("cannot read CA file: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("refused: CA file is larger than 64 KiB".into());
    }
    if contains(&bytes, b"PRIVATE KEY-----") {
        return Err("refused: file contains a private key block".into());
    }
    let (_, pem) = x509_parser::pem::parse_x509_pem(&bytes)
        .map_err(|_| "refused: file is not a PEM certificate".to_string())?;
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
    Ok(Checked { sha256, bytes })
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

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|window| window == needle)
}
