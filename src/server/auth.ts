import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { SessionInfo, UserAccount } from '../shared/types.ts';

export interface ActiveSession {
  token: string;
  userId: string;
  tenantId: string | null;
  branchId: string | null;
  roleName: string;
  permissions: string[];
  isSuperAdmin: boolean;
  email: string;
  name: string;
  impersonation?: {
    superAdminId: string;
    superAdminEmail: string;
    tenantId: string;
    tenantName: string;
    startedAt: string;
  };
  createdAt: number;
  expiresAt: number;
}

export interface AuthedRequest extends Request {
  session?: ActiveSession;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const sessions = new Map<string, ActiveSession>();

export function hashSecret(plain: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, actualSalt, 32).toString('hex');
  return { salt: actualSalt, hash: derived };
}

export function verifySecret(plain: string, salt: string, expectedHash: string): boolean {
  if (!plain || !salt || !expectedHash) return false;
  const candidate = crypto.scryptSync(plain, salt, 32).toString('hex');
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signTokenPayload(rawToken: string): string {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
  return `${rawToken}.${sig}`;
}

function verifyTokenSignature(signedToken: string): boolean {
  const parts = signedToken.split('.');
  if (parts.length !== 2) return false;
  const [raw, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(raw).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSession(
  user: UserAccount,
  roleName: string,
  permissions: string[]
): ActiveSession {
  const raw = crypto.randomBytes(32).toString('hex');
  const token = signTokenPayload(raw);
  const now = Date.now();
  const session: ActiveSession = {
    token,
    userId: user.id,
    tenantId: user.tenantId,
    branchId: user.branchId,
    roleName,
    permissions,
    isSuperAdmin: user.isSuperAdmin,
    email: user.email,
    name: user.name,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  sessions.set(token, session);
  return session;
}

export function getSessionByToken(token: string | undefined): ActiveSession | null {
  if (!token || !verifyTokenSignature(token)) return null;
  const found = sessions.get(token);
  if (!found) return null;
  if (Date.now() > found.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return found;
}

export function destroySession(token: string): void {
  sessions.delete(token);
}

export function toPublicSessionInfo(session: ActiveSession): SessionInfo {
  return {
    token: session.token,
    user: {
      id: session.userId,
      name: session.name,
      email: session.email,
      tenantId: session.impersonation ? session.impersonation.tenantId : session.tenantId,
      branchId: session.branchId,
      roleName: session.roleName,
      permissions: session.permissions,
      isSuperAdmin: session.isSuperAdmin,
    },
    impersonation: session.impersonation
      ? {
          superAdminEmail: session.impersonation.superAdminEmail,
          tenantId: session.impersonation.tenantId,
          tenantName: session.impersonation.tenantName,
          startedAt: session.impersonation.startedAt,
        }
      : undefined,
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const session = getSessionByToken(token);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.session = session;
  next();
}

export function requireTenantContext(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = req.session;
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const activeTenantId = session.impersonation ? session.impersonation.tenantId : session.tenantId;
  if (!activeTenantId) {
    res.status(403).json({ error: 'No active tenant workspace selected. Impersonate a tenant or sign into a tenant account.' });
    return;
  }
  const headerTenantId = typeof req.headers['x-tenant-id'] === 'string' ? req.headers['x-tenant-id'].trim() : '';
  if (headerTenantId && headerTenantId !== activeTenantId) {
    res.status(403).json({ error: 'Cross-tenant access denied: X-Tenant-Id does not match your active session.' });
    return;
  }
  next();
}

export function requirePermission(permission: string) {
  const legacyMap: Record<string, string[]> = {
    'pos:sell': ['pos:create', 'pos:*'],
    'mfs:transact': ['mfs_qr:create', 'flexiload:create', 'mfs_qr:*', 'flexiload:*'],
    'customers:read': ['customers:view', 'customers:*'],
    'customers:settle': ['customers:create', 'customers:edit', 'drawers:create', 'customers:*'],
    'shift:close': ['drawers:edit', 'accounting:create'],
  };
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const session = req.session;
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const [mod] = permission.split(':');
    const aliases = legacyMap[permission] || [];
    if (
      session.isSuperAdmin ||
      session.permissions.includes('*') ||
      session.permissions.includes(permission) ||
      session.permissions.includes(`${mod}:*`) ||
      aliases.some((a) => session.permissions.includes(a))
    ) {
      next();
      return;
    }
    res.status(403).json({ error: `Permission denied: requires '${permission}'.` });
  };
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = req.session;
  if (!session || !session.isSuperAdmin) {
    res.status(403).json({ error: 'Super Admin privileges required.' });
    return;
  }
  next();
}

export function requireSuperAdminPermission(permission: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const session = req.session;
    if (!session || !session.isSuperAdmin) {
      res.status(403).json({ error: 'Super Admin privileges required.' });
      return;
    }
    if (session.permissions.includes('*') || session.permissions.includes(permission)) {
      next();
      return;
    }
    res.status(403).json({ error: `Super Admin permission denied: requires '${permission}'.` });
  };
}

/**
 * Strips NoSQL operator keys (`$...`) and prototype-pollution keys from untrusted JSON bodies.
 */
export function sanitizePayload<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => sanitizePayload(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.startsWith('$')) {
        continue;
      }
      clean[k] = sanitizePayload(v);
    }
    return clean as T;
  }
  return input;
}

/**
 * Validates user-supplied webhook URLs to prevent SSRF (blocks non-http/https, loopback, and private IP ranges).
 */
export function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
