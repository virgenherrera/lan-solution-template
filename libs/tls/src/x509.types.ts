export interface PemPair {
  readonly certPem: string;
  readonly keyPem: string;
}

export interface CreateCaInput {
  readonly commonName: string;
  readonly years: number;
  readonly now: Date;
}

export interface IssueLeafInput {
  readonly ca: PemPair;
  readonly commonName: string;
  readonly dnsNames: readonly string[];
  readonly ipAddresses: readonly string[];
  readonly days: number;
  readonly now: Date;
}

export interface ReissueDecision {
  readonly reissue: boolean;
  readonly reasons: string[];
}
