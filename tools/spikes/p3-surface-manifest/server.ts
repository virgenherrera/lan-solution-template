import { randomBytes, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import {
  CATALOGUE,
  FLAG_NAMES,
  ROLES,
  SURFACES,
  formFactorOf,
  permits,
  remoteManifest,
  type Flags,
  type Grant,
  type Role,
  type Surface,
} from './model.js';
import { sign, verify } from './tokens.js';

const adminSecret = process.env.P3_ADMIN_SECRET ?? '';
const flagsFile = process.env.P3_FLAGS_FILE ?? '';
if (adminSecret === '' || flagsFile === '') {
  process.stderr.write(
    'P3 FATAL P3_ADMIN_SECRET and P3_FLAGS_FILE are required\n',
  );
  process.exit(2);
}
const serverKey = process.env.P3_SERVER_KEY
  ? Buffer.from(process.env.P3_SERVER_KEY, 'utf8')
  : randomBytes(32);
const port = Number(process.env.P3_PORT ?? '0');
const pluginDir = join(import.meta.dir, 'plugins');
const grants = new Map<string, Grant>();
const DEFAULT_TTL_SECONDS = 3600;
const MAX_TTL_SECONDS = 86400;
const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const RAW_TRAVERSAL = /%|\.\.|\\/;
const PLUGIN_ID = /^[a-z0-9-]+$/;
const PLUGIN_VERSION = /^\d+\.\d+\.\d+$/;
const PLUGIN_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

type PluginPath =
  | {
      readonly kind: 'ok';
      readonly id: string;
      readonly version: string;
      readonly file: string;
    }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'none' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSurface(value: unknown): value is Surface {
  return (
    typeof value === 'string' && (SURFACES as readonly string[]).includes(value)
  );
}

function isRole(value: unknown): value is Role {
  return (
    typeof value === 'string' && (ROLES as readonly string[]).includes(value)
  );
}

function isFlags(value: unknown): value is Flags {
  return (
    isRecord(value) && Object.values(value).every((v) => typeof v === 'boolean')
  );
}

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function unauthorized(): Response {
  return json(401, { error: 'unauthorized' }, { 'www-authenticate': 'Bearer' });
}

function safeEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req: Request): Promise<unknown> {
  return req.json().catch(() => undefined);
}

async function readFlags(): Promise<Flags> {
  const file = Bun.file(flagsFile);
  if (!(await file.exists())) return {};
  const parsed: unknown = JSON.parse(await file.text());
  if (!isFlags(parsed))
    throw new Error('flags file must map flag names to booleans');
  return parsed;
}

function authenticate(req: Request): Grant | null {
  const token = BEARER.exec(req.headers.get('authorization') ?? '')?.[1];
  if (token === undefined) return null;
  const claims = verify(token, serverKey, Date.now());
  if (claims === null) return null;
  const grant = grants.get(claims.deviceId);
  if (
    grant === undefined ||
    grant.surface !== claims.surface ||
    grant.role !== claims.role ||
    grant.expiresAt !== claims.exp
  ) {
    return null;
  }
  return {
    deviceId: claims.deviceId,
    surface: claims.surface,
    role: claims.role,
    expiresAt: claims.exp,
  };
}

async function pair(req: Request): Promise<Response> {
  if (!safeEqual(req.headers.get('x-admin-secret') ?? '', adminSecret)) {
    return json(401, { error: 'admin secret required' });
  }
  const body = await readBody(req);
  if (!isRecord(body))
    return json(400, { error: 'body must be a JSON object' });
  const deviceId = body.deviceId;
  const surface = body.surface;
  const role = body.role;
  const ttl =
    body.ttlSeconds === undefined ? DEFAULT_TTL_SECONDS : body.ttlSeconds;
  if (typeof deviceId !== 'string' || !DEVICE_ID.test(deviceId)) {
    return json(400, { error: 'deviceId must match [A-Za-z0-9_-]{1,64}' });
  }
  if (!isSurface(surface)) return json(400, { error: 'unknown surface' });
  if (!isRole(role)) return json(400, { error: 'unknown role' });
  if (
    typeof ttl !== 'number' ||
    !Number.isInteger(ttl) ||
    ttl < 1 ||
    ttl > MAX_TTL_SECONDS
  ) {
    return json(400, { error: 'ttlSeconds must be an integer 1..86400' });
  }
  const expiresAt = Date.now() + ttl * 1000;
  const grant: Grant = { deviceId, surface, role, expiresAt };
  grants.set(deviceId, grant);
  const token = sign({ deviceId, surface, role, exp: expiresAt }, serverKey);
  return json(201, { token, grant });
}

async function manifest(req: Request): Promise<Response> {
  const grant = authenticate(req);
  if (grant === null) return unauthorized();
  const remotes = remoteManifest(grant.surface, grant.role, await readFlags());
  return json(200, remotes, {
    'x-p3-effective-surface': grant.surface,
    'x-p3-form-factor': formFactorOf(grant.surface),
  });
}

function parsePluginPath(pathname: string): PluginPath {
  const parts = pathname.split('/');
  if (parts.length !== 5 || parts[0] !== '' || parts[1] !== 'plugins') {
    return { kind: 'none' };
  }
  const [, , id = '', version = '', file = ''] = parts;
  if ([id, version, file].some((part) => RAW_TRAVERSAL.test(part))) {
    return { kind: 'rejected' };
  }
  if (
    !PLUGIN_ID.test(id) ||
    !PLUGIN_VERSION.test(version) ||
    !PLUGIN_FILE.test(file)
  ) {
    return { kind: 'rejected' };
  }
  return { kind: 'ok', id, version, file };
}

async function plugin(req: Request, pathname: string): Promise<Response> {
  const grant = authenticate(req);
  if (grant === null) return unauthorized();
  const parsed = parsePluginPath(pathname);
  if (parsed.kind === 'none') return json(404, { error: 'not found' });
  if (parsed.kind === 'rejected') return json(400, { error: 'path rejected' });
  const ext = CATALOGUE.find((candidate) => candidate.id === parsed.id);
  if (
    ext === undefined ||
    ext.version !== parsed.version ||
    !ext.exposes.includes(parsed.file)
  ) {
    return json(404, { error: 'not found' });
  }
  if (!permits(ext, grant.surface, grant.role, await readFlags())) {
    return json(403, { error: 'forbidden' });
  }
  const file = Bun.file(join(pluginDir, ext.id, ext.version, parsed.file));
  if (!(await file.exists())) return json(404, { error: 'not found' });
  return new Response(file, {
    headers: {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-cache',
    },
  });
}

async function setFlag(req: Request): Promise<Response> {
  const grant = authenticate(req);
  if (grant === null) return unauthorized();
  if (grant.role !== 'admin')
    return json(403, { error: 'admin role required' });
  const body = await readBody(req);
  if (!isRecord(body))
    return json(400, { error: 'body must be a JSON object' });
  const name = body.name;
  const enabled = body.enabled;
  if (typeof name !== 'string' || !FLAG_NAMES.includes(name)) {
    return json(400, { error: 'unknown flag' });
  }
  if (typeof enabled !== 'boolean')
    return json(400, { error: 'enabled must be boolean' });
  const flags = await readFlags();
  flags[name] = enabled;
  await Bun.write(flagsFile, `${JSON.stringify(flags, null, 2)}\n`);
  return json(200, flags);
}

async function handle(req: Request): Promise<Response> {
  const { pathname } = new URL(req.url);
  try {
    if (req.method === 'POST' && pathname === '/pair') return await pair(req);
    if (req.method === 'GET' && pathname === '/manifest')
      return await manifest(req);
    if (req.method === 'GET' && pathname.startsWith('/plugins/')) {
      return await plugin(req, pathname);
    }
    if (req.method === 'POST' && pathname === '/admin/flags')
      return await setFlag(req);
    return json(404, { error: 'not found' });
  } catch (error) {
    return json(500, { error: String(error) });
  }
}

const server = Bun.serve({ port, hostname: '127.0.0.1', fetch: handle });
process.stdout.write(`P3 LISTEN ${server.port}\n`);
