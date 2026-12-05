export const SURFACES = [
  'server-desktop',
  'client-desktop',
  'pwa-desktop',
  'web-desktop',
  'pwa-mobile',
  'web-mobile',
] as const;
export type Surface = (typeof SURFACES)[number];

export const FORM_FACTORS = ['small', 'large'] as const;
export type FormFactor = (typeof FORM_FACTORS)[number];

export const ROLES = ['viewer', 'operator', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export type Kind = 'ui' | 'server';

export type Flags = Record<string, boolean>;

export interface ExtensionManifest {
  readonly id: string;
  readonly version: string;
  readonly kind: Kind;
  readonly targets: readonly Surface[];
  readonly formFactors: readonly FormFactor[];
  readonly minRole: Role;
  readonly when?: string;
  readonly exposes: readonly string[];
}

export interface Grant {
  readonly deviceId: string;
  readonly surface: Surface;
  readonly role: Role;
  readonly expiresAt: number;
}

export const REMOTE_ENTRY = 'remoteEntry.js';

const MOBILE_SURFACES: readonly Surface[] = ['pwa-mobile', 'web-mobile'];

export const CATALOGUE: readonly ExtensionManifest[] = [
  {
    id: 'ui-all-surfaces',
    version: '1.0.0',
    kind: 'ui',
    targets: SURFACES,
    formFactors: FORM_FACTORS,
    minRole: 'viewer',
    exposes: [REMOTE_ENTRY],
  },
  {
    id: 'ui-mobile-only',
    version: '1.0.0',
    kind: 'ui',
    targets: MOBILE_SURFACES,
    formFactors: ['small'],
    minRole: 'viewer',
    exposes: [REMOTE_ENTRY],
  },
  {
    id: 'ui-desktop-apps-only',
    version: '1.0.0',
    kind: 'ui',
    targets: ['server-desktop', 'client-desktop'],
    formFactors: ['large'],
    minRole: 'viewer',
    exposes: [REMOTE_ENTRY],
  },
  {
    id: 'admin-server-panel',
    version: '1.0.0',
    kind: 'ui',
    targets: ['server-desktop'],
    formFactors: ['large'],
    minRole: 'admin',
    exposes: [REMOTE_ENTRY],
  },
  {
    id: 'server-backend-probe',
    version: '1.0.0',
    kind: 'server',
    targets: SURFACES,
    formFactors: FORM_FACTORS,
    minRole: 'viewer',
    exposes: [REMOTE_ENTRY],
  },
  {
    id: 'flag-gated-panel',
    version: '1.0.0',
    kind: 'ui',
    targets: SURFACES,
    formFactors: FORM_FACTORS,
    minRole: 'viewer',
    when: 'flag-demo-gate',
    exposes: [REMOTE_ENTRY],
  },
];

export const FLAG_NAMES: readonly string[] = [
  ...new Set(
    CATALOGUE.flatMap((ext) => (ext.when === undefined ? [] : [ext.when])),
  ),
];

export function formFactorOf(surface: Surface): FormFactor {
  return MOBILE_SURFACES.includes(surface) ? 'small' : 'large';
}

export function roleRank(role: Role): number {
  return ROLES.indexOf(role);
}

export function permits(
  ext: ExtensionManifest,
  surface: Surface,
  role: Role,
  flags: Flags,
): boolean {
  if (!ext.targets.includes(surface)) return false;
  if (!ext.formFactors.includes(formFactorOf(surface))) return false;
  if (roleRank(role) < roleRank(ext.minRole)) return false;
  if (ext.when !== undefined && flags[ext.when] !== true) return false;
  return ext.kind === 'ui' || surface === 'server-desktop';
}

export function remoteUrl(ext: ExtensionManifest): string {
  return `./plugins/${ext.id}/${ext.version}/${REMOTE_ENTRY}`;
}

export function remoteManifest(
  surface: Surface,
  role: Role,
  flags: Flags,
): Record<string, string> {
  const entries = CATALOGUE.filter((ext) =>
    permits(ext, surface, role, flags),
  ).map((ext) => [ext.id, remoteUrl(ext)] as const);
  return Object.fromEntries(entries);
}
