import { createHash, randomBytes } from 'node:crypto';
import type { AuthUser, UserRole } from '@intiva/shared';
import { eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { db } from '../db/index.js';
import { sessions, users } from '../db/schema.js';
import { AppError, ForbiddenError, UnauthorizedError } from '../lib/errors.js';

export const SESSION_COOKIE_NAME = 'intiva_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface AuthVariables {
  requestId: string;
  user?: AuthUser;
  sessionId?: string;
}

export function hashSessionToken(rawToken: string): string {
  const secret = process.env.SESSION_SECRET ?? 'dev-session-secret-replace-in-production-32chars';
  return createHash('sha256').update(`${secret}:${rawToken}`).digest('hex');
}

export async function createSession(userId: string): Promise<{
  token: string;
  sessionId: string;
  expiresAt: Date;
}> {
  const token = randomBytes(32).toString('hex');
  const sessionId = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    expiresAt,
  });

  return { token, sessionId, expiresAt };
}

export async function deleteSessionByToken(rawToken: string): Promise<void> {
  const sessionId = hashSessionToken(rawToken);
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export function setSessionCookie(c: Context, rawToken: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
}

/**
 * Verifies the HttpOnly session cookie against PostgreSQL `sessions` + `users`,
 * rejects expired sessions (401), and strictly blocks suspended accounts (403).
 */
export const requireAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) {
    throw new UnauthorizedError('Authentication required');
  }

  const sessionId = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isSuspended: users.isSuspended,
      tenantId: users.tenantId,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, sessionId))
    .limit(1);

  const record = rows[0];
  if (!record) {
    clearSessionCookie(c);
    throw new UnauthorizedError('Session is invalid or expired');
  }

  if (record.isSuspended) {
    clearSessionCookie(c);
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
  }

  if (record.expiresAt <= now) {
    clearSessionCookie(c);
    throw new UnauthorizedError('Session is invalid or expired');
  }

  const authUser: AuthUser = {
    id: record.id,
    email: record.email,
    fullName: record.fullName,
    role: record.role,
    isSuspended: record.isSuspended,
    tenantId: record.tenantId,
  };

  c.set('user', authUser);
  c.set('sessionId', record.sessionId);
  await next();
};

/**
 * Enforces role-based access control on top of `requireAuth`.
 */
export function requireRole(
  allowedRoles: readonly UserRole[],
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) {
      throw new UnauthorizedError('Authentication required');
    }
    if (user.isSuspended) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
    }
    if (!allowedRoles.includes(user.role)) {
      throw new ForbiddenError(
        `Role '${user.role}' is not permitted to perform this action`,
      );
    }
    await next();
  };
}
