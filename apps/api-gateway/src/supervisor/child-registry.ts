// The declared children, in start order. Adding a child = one entry here plus its `--service <name>` role.
export interface ChildSpec {
  readonly name: string;
  // The supervisor pings the child after `ready` and counts the pong as part of readiness.
  readonly ping: boolean;
}

export const CHILD_REGISTRY: readonly ChildSpec[] = [
  { name: 'gateway', ping: false },
  { name: 'extension-host', ping: true },
];

export const CHILD_NAMES = CHILD_REGISTRY.map((spec) => spec.name) as [
  string,
  ...string[],
];
