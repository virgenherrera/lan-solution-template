use std::sync::Arc;

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::{aws_lc_rs, CryptoProvider};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, SignatureScheme};
use sha2::{Digest, Sha256};
use x509_parser::prelude::{FromDer, X509Certificate};

/// Accepts exactly one end-entity certificate, identified by sha256(SPKI).
/// Server name, validity, chain and trust store are not consulted; the
/// handshake signature is still verified by the real crypto provider.
#[derive(Debug)]
struct PinVerifier {
    pin: String,
    provider: Arc<CryptoProvider>,
}

fn spki_sha256_hex(cert: &CertificateDer<'_>) -> Result<String, rustls::Error> {
    let (_, parsed) = X509Certificate::from_der(cert.as_ref())
        .map_err(|_| rustls::Error::General("end-entity certificate is not valid DER".into()))?;
    let digest = Sha256::digest(parsed.tbs_certificate.subject_pki.raw);
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

impl ServerCertVerifier for PinVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        let got = spki_sha256_hex(end_entity)?;
        if got == self.pin {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(rustls::Error::General(format!(
                "pin mismatch: server key sha256 {got}"
            )))
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider
            .signature_verification_algorithms
            .supported_schemes()
    }
}

/// Accepts 64 hex digits, any case, optional `:` separators. Returns lowercase hex.
fn parse_pin(raw: &str) -> Result<String, String> {
    let hex: String = raw.chars().filter(|c| *c != ':').collect::<String>().to_ascii_lowercase();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(hex)
    } else {
        Err("malformed --pin: expected 64 hex digits (sha256 of SPKI), ':' allowed".into())
    }
}

fn chain(e: &dyn std::error::Error) -> String {
    let mut s = e.to_string();
    let mut cur = e.source();
    while let Some(c) = cur {
        s.push_str(": ");
        s.push_str(&c.to_string());
        cur = c.source();
    }
    s
}

async fn run(url: &str, pin: Option<&str>) -> Result<(u16, usize), String> {
    let builder = reqwest::Client::builder();
    let builder = match pin {
        Some(raw) => {
            let pin = parse_pin(raw)?;
            let provider = Arc::new(aws_lc_rs::default_provider());
            let config = ClientConfig::builder_with_provider(provider.clone())
                .with_safe_default_protocol_versions()
                .map_err(|e| e.to_string())?
                .dangerous()
                .with_custom_certificate_verifier(Arc::new(PinVerifier { pin, provider }))
                .with_no_client_auth();
            builder.use_preconfigured_tls(config)
        }
        None => builder,
    };
    let client = builder.build().map_err(|e| chain(&e))?;
    let res = client.get(url).send().await.map_err(|e| chain(&e))?;
    let status = res.status().as_u16();
    let body = res.bytes().await.map_err(|e| chain(&e))?;
    Ok((status, body.len()))
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (mut url, mut pin) = (None, None);
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--url" => url = it.next().cloned(),
            "--pin" => pin = it.next().cloned(),
            _ => {}
        }
    }
    let result = match url {
        Some(u) => run(&u, pin.as_deref()).await,
        None => Err("usage: client --url <https url> [--pin <hex sha256 of SPKI>]".into()),
    };
    let (line, code) = match result {
        Ok((status, bytes)) => (
            serde_json::json!({"ok": true, "status": status, "bytes": bytes, "error": null}),
            0,
        ),
        Err(e) => (
            serde_json::json!({"ok": false, "status": null, "bytes": null, "error": e}),
            1,
        ),
    };
    println!("{line}");
    std::process::exit(code);
}
