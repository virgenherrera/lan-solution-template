// A configuration problem: the file and one reason. Libraries throw it; the entry point decides the exit code (78) and the stderr line.
export class ConfigError extends Error {
  constructor(
    readonly path: string,
    readonly reason: string,
  ) {
    super(reason);
    this.name = 'ConfigError';
  }
}
