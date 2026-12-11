import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { dbRepo, toSafeUser, type SafeUserRecord, type UserRole } from '../db/repository.ts';
import { getRequestContext } from './requestContext.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env['AUTH_SESSION_SECRET']?.trim() || EPHEMERAL_SESSION_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const candidate = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const original = Buffer.from(originalHex, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

export function signSessionToken(payload: { sid: string; uid: number; role: UserRole; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string,
): { sid: string; uid: number; role: UserRole; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sid: string;
      uid: number;
      role: UserRole;
      exp: number;
    };
    if (!parsed.sid || typeof parsed.uid !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthRequest extends Request {
  authUser?: SafeUserRecord;
  sessionTokenId?: string;
}

function authErrorMeta() {
  const ctx = getRequestContext();
  return { requestId: ctx?.requestId ?? null, traceId: ctx?.traceId ?? null };
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required', ...authErrorMeta() });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expired or invalid', ...authErrorMeta() });
    return;
  }
  try {
    const active = await dbRepo.getActiveSession(decoded.sid);
    if (!active) {
      res.status(401).json({ error: 'Session revoked or expired', ...authErrorMeta() });
      return;
    }
    req.authUser = toSafeUser(active.user);
    req.sessionTokenId = decoded.sid;
    next();
  } catch (error) {
    console.error('Auth session lookup failed:', { ...authErrorMeta(), error });
    res.status(500).json({ error: 'Authentication check failed', ...authErrorMeta() });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required', ...authErrorMeta() });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required for this operation', ...authErrorMeta() });
    return;
  }
  next();
}
