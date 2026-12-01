export class CertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CertError';
  }
}
