export const OID_COMMON_NAME = '2.5.4.3';
export const OID_ECDSA_SHA256 = '1.2.840.10045.4.3.2';
export const OID_SUBJECT_KEY_IDENTIFIER = '2.5.29.14';
export const OID_KEY_USAGE = '2.5.29.15';
export const OID_SUBJECT_ALT_NAME = '2.5.29.17';
export const OID_BASIC_CONSTRAINTS = '2.5.29.19';
export const OID_AUTHORITY_KEY_IDENTIFIER = '2.5.29.35';
export const OID_EXT_KEY_USAGE = '2.5.29.37';
export const OID_SERVER_AUTH = '1.3.6.1.5.5.7.3.1';

export const GENERAL_NAME_DNS = 2;
export const GENERAL_NAME_IP = 7;

export const X509_VERSION_3 = 2;
export const TAG_EXTENSIONS = 3;
export const TAG_VERSION = 0;
export const TAG_AUTHORITY_KEY_ID = 0;

export const KEY_USAGE_CERT_SIGN_AND_CRL_SIGN = { byte: 0x06, unusedBits: 1 };
export const KEY_USAGE_DIGITAL_SIGNATURE = { byte: 0x80, unusedBits: 7 };

export const SERIAL_RANDOM_BYTES = 15;
export const CLOCK_SKEW_MS = 60_000;
export const DAY_MS = 86_400_000;
