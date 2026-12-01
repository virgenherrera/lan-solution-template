export interface CertFiles {
  readonly dir: string;
  readonly caCert: string;
  readonly caKey: string;
  readonly leafCert: string;
  readonly leafKey: string;
}

export interface CertMaterial {
  readonly files: CertFiles;
  readonly leafCertPem: string;
  readonly leafKeyPem: string;
  readonly names: string[];
  readonly caSha256: string;
  readonly caValidTo: string;
  readonly notices: string[];
}
