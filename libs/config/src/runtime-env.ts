export interface RuntimeEnv {
  readonly mainPath: string;
  readonly execPath: string;
  readonly cwd: string;
}

export function createRuntimeEnv(): RuntimeEnv {
  return {
    mainPath: Bun.main,
    execPath: process.execPath,
    get cwd() {
      return process.cwd();
    },
  };
}
