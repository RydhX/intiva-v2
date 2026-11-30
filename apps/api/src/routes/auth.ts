import { type AuthUser, loginInputSchema } from '@intiva/shared';
import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { db } from '../db/index.js';
import { auditLogs, users } from '../db/schema.js';
import { AppError, UnauthorizedError } from '../lib/errors.js';
import { verifyPassword } from '../lib/password.js';
import {
  type AuthVariables,
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  createSession,
  deleteSessionByToken,
  requireAuth,
  setSessionCookie,
} from '../middleware/auth.js';

export const authRouter = new Hono<{ Variables: AuthVariables }>();

authRouter.post('/login', async (c) => {
  const body = await c.req.json();
  const parsed = loginInputSchema.parse(body);
  const normalizedEmail = parsed.email.toLowerCase();

  const rows = await db
    .select()
    .from(users)
    .where(sql`LOWER(${users.email}) = ${normalizedEmail}`)
    .limit(1);

  const userRecord = rows[0];
  if (!userRecord || !verifyPassword(parsed.password, userRecord.passwordHash)) {
    throw new UnauthorizedError('Invalid email or password');
  }

  if (userRecord.isSuspended) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
  }

  const { token, expiresAt } = await createSession(userRecord.id);
  setSessionCookie(c, token, expiresAt);

  await db.insert(auditLogs).values({
    entityType: 'USER',
    entityId: userRecord.id,
    action: 'LOGIN',
    actorId: userRecord.id,
    details: { email: userRecord.email, role: userRecord.role },
  });

  const user: AuthUser = {
    id: userRecord.id,
    email: userRecord.email,
    fullName: userRecord.fullName,
    role: userRecord.role,
    isSuspended: userRecord.isSuspended,
    tenantId: userRecord.tenantId,
  };

  return c.json({ user }, 200);
});

authRouter.post('/logout', async (c) => {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (rawToken) {
    await deleteSessionByToken(rawToken);
  }
  clearSessionCookie(c);
  return c.json({ ok: true }, 200);
});

authRouter.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  if (!user) {
    throw new UnauthorizedError('Authentication required');
  }

  // Re-verify fresh user record for complete accuracy
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isSuspended: users.isSuspended,
      tenantId: users.tenantId,
    })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);

  const fresh = rows[0];
  if (!fresh) {
    clearSessionCookie(c);
    throw new UnauthorizedError('User no longer exists');
  }
  if (fresh.isSuspended) {
    clearSessionCookie(c);
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
  }

  return c.json({ user: fresh }, 200);
});
