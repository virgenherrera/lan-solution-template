// Minimal ambient surface used by the spike; @types/bun is not installed in the workspace.
declare const Bun: {
  readonly version: string;
  readonly embeddedFiles: readonly Blob[];
};
