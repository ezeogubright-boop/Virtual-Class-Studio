// src/lib/auth-server.ts
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  notifications,
  platformSettings,
  resources,
  subscriptionPlans,
  userSessions,
  users,
  userSubscriptions,
} from '../db/schema.ts';
import { adminAuth } from './firebase-admin.ts';
import { getRealtimeHub } from './realtime-hub.ts';

declare global {
  var _vcsSessionSecret: string | undefined;
  var _vcsSessionSecretPromise: Promise<string> | undefined;
}

export function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!global._vcsSessionSecret) {
    global._vcsSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return global._vcsSessionSecret;
}

export async function ensureSessionSecret(): Promise<string> {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (global._vcsSessionSecret) {
    return global._vcsSessionSecret;
  }
  if (!global._vcsSessionSecretPromise) {
    global._vcsSessionSecretPromise = (async () => {
      try {
        const rows = await db
          .select()
          .from(platformSettings)
          .where(eq(platformSettings.key, 'system_session_secret'))
          .limit(1);
        const existingSecret = (rows[0]?.value as { secret?: string } | undefined)?.secret;
        if (typeof existingSecret === 'string' && existingSecret.length >= 32) {
          global._vcsSessionSecret = existingSecret;
          return existingSecret;
        }

        const generated = crypto.randomBytes(32).toString('hex');
        await db
          .insert(platformSettings)
          .values({
            key: 'system_session_secret',
            value: { secret: generated },
          })
          .onConflictDoNothing({ target: platformSettings.key });

        const reread = await db
          .select()
          .from(platformSettings)
          .where(eq(platformSettings.key, 'system_session_secret'))
          .limit(1);
        const finalSecret =
          (reread[0]?.value as { secret?: string } | undefined)?.secret || generated;
        global._vcsSessionSecret = finalSecret;
        return finalSecret;
      } catch (err) {
        console.error('ensureSessionSecret fallback error:', err);
        if (!global._vcsSessionSecret) {
          global._vcsSessionSecret = crypto.randomBytes(32).toString('hex');
        }
        return global._vcsSessionSecret;
      } finally {
        global._vcsSessionSecretPromise = undefined;
      }
    })();
  }
  return global._vcsSessionSecretPromise;
}

export const AUTHORIZED_ADMIN_EMAIL = (
  process.env.AUTHORIZED_ADMIN_EMAIL || 'ezeogubright@gmail.com'
)
  .trim()
  .toLowerCase();

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const a = Buffer.from(normalized, 'utf8');
  const b = Buffer.from(AUTHORIZED_ADMIN_EMAIL, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export const SESSION_COOKIE_NAME = 'vcs_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signSessionPayload(sessionId: string, userId: number): string {
  const payload = `${sessionId}.${userId}.${Date.now()}`;
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function verifySignedTokenStructure(token: string): { sessionId: string; userId: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  let payload: string;
  try {
    payload = Buffer.from(encodedPayload, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  const [sessionId, userIdStr] = payload.split('.');
  const userId = Number(userIdStr);
  if (!sessionId || !Number.isInteger(userId) || userId <= 0) return null;
  return { sessionId, userId };
}

export function extractRequestNetworkIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim().slice(0, 64);
  return '';
}

function generateCandidateSessionIp(): string {
  // Allocate from 10.2.0.1 – 10.254.255.254 so every login session receives a unique, non-clashing IPv4
  const octet2 = crypto.randomInt(2, 255);
  const octet3 = crypto.randomInt(0, 256);
  const octet4 = crypto.randomInt(1, 255);
  return `10.${octet2}.${octet3}.${octet4}`;
}

export async function createUserSession(
  userId: number,
  userAgent = '',
  networkIp = ''
): Promise<{ token: string; expiresAt: Date; sessionIp: string }> {
  try {
    await ensureSessionSecret();
    const rawId = crypto.randomBytes(24).toString('base64url');
    const token = signSessionPayload(rawId, userId);
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const cleanNetIp = networkIp.trim().slice(0, 64);

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidateIp = generateCandidateSessionIp();
      try {
        await db.insert(userSessions).values({
          userId,
          tokenHash,
          userAgent: userAgent.slice(0, 250),
          ipAddress: candidateIp,
          networkIp: cleanNetIp,
          expiresAt,
        });
        return { token, expiresAt, sessionIp: candidateIp };
      } catch (err: unknown) {
        const pgCode =
          (err as { code?: string; cause?: { code?: string } })?.code ||
          (err as { cause?: { code?: string } })?.cause?.code;
        if (pgCode === '23505' && attempt < 11) {
          // Retry immediately on ultra-rare random IP collision
          continue;
        }
        throw err;
      }
    }

    throw new Error('Could not allocate unique session IP.');
  } catch (error) {
    throw new Error('Failed to create session.', { cause: error });
  }
}

export async function getSessionIpForToken(token: string): Promise<string | null> {
  if (!token) return null;
  const parsed = verifySignedTokenStructure(token);
  if (!parsed) return null;
  try {
    const [row] = await db
      .select({ ipAddress: userSessions.ipAddress })
      .from(userSessions)
      .where(
        and(
          eq(userSessions.tokenHash, hashToken(token)),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, new Date())
        )
      )
      .limit(1);
    return row?.ipAddress || null;
  } catch {
    return null;
  }
}

function isHttpsRequest(req?: NextRequest): boolean {
  if (!req) return process.env.NODE_ENV === 'production';
  const fwdProto = req.headers.get('x-forwarded-proto') || '';
  if (fwdProto) return fwdProto.split(',')[0].trim().toLowerCase() === 'https';
  return req.nextUrl.protocol === 'https:';
}

export function attachSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date,
  req?: NextRequest
): void {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse, req?: NextRequest): void {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
    maxAge: 0,
  });
}

export type AuthenticatedUser = typeof users.$inferSelect;

export function isAuthorizedAdmin(user: AuthenticatedUser | null | undefined): boolean {
  return Boolean(
    user &&
      !user.isSuspended &&
      user.role === 'admin' &&
      isAuthorizedAdminEmail(user.email)
  );
}

function normalizeAuthenticatedUser(user: AuthenticatedUser): AuthenticatedUser {
  if (!isAuthorizedAdminEmail(user.email) && user.role !== 'student') {
    return { ...user, role: 'student' };
  }
  return user;
}

const SESSION_CACHE_TTL_MS = 8000;
const ENTITLEMENTS_CACHE_TTL_MS = 8000;

interface CachedSessionEntry {
  user: AuthenticatedUser;
  expiresAtMs: number;
}

type EntitlementsResult = {
  plan: typeof subscriptionPlans.$inferSelect;
  subscription: typeof userSubscriptions.$inferSelect | null;
  usage: {
    activeClassrooms: number;
    storageUsedMb: number;
  };
};

declare global {
  var _vcsSessionCache: Map<string, CachedSessionEntry> | undefined;
  var _vcsEntitlementsCache: Map<number, { data: EntitlementsResult; expiresAtMs: number }> | undefined;
}

function getSessionCache() {
  if (!global._vcsSessionCache) global._vcsSessionCache = new Map();
  return global._vcsSessionCache;
}

function getEntitlementsCache() {
  if (!global._vcsEntitlementsCache) global._vcsEntitlementsCache = new Map();
  return global._vcsEntitlementsCache;
}

export function invalidateUserAuthCache(userId?: number) {
  if (typeof userId === 'number') {
    getEntitlementsCache().delete(userId);
    const sCache = getSessionCache();
    for (const [k, v] of sCache.entries()) {
      if (v.user.id === userId) sCache.delete(k);
    }
  } else {
    getSessionCache().clear();
    getEntitlementsCache().clear();
  }
}

export type FirebaseAuthResult =
  | { ok: true; user: AuthenticatedUser; isNewUser: boolean }
  | { ok: false; status: number; error: string };

const JWT_FORMAT_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export async function authenticateFirebaseIdToken(
  token: string,
  options: {
    trackLogin?: boolean;
    portal?: 'student' | 'admin';
    preserveExistingRole?: boolean;
  } = {}
): Promise<FirebaseAuthResult> {
  if (!token || token.length < 16 || !JWT_FORMAT_REGEX.test(token)) {
    return { ok: false, status: 400, error: 'Missing or invalid Google authentication token.' };
  }

  let decoded: Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (err) {
    const code = (err as { code?: string })?.code || 'unknown';
    console.warn('Firebase ID token verification rejected:', code);
    return {
      ok: false,
      status: 401,
      error: 'Google sign-in token could not be verified or has expired. Please try again.',
    };
  }

  const email = (decoded.email || '').trim().toLowerCase();
  if (!email) {
    return {
      ok: false,
      status: 400,
      error: 'Google account did not return a verified email address.',
    };
  }

  const isAdminEmail = isAuthorizedAdminEmail(email);
  const requestedPortal = options.portal || 'student';

  if (requestedPortal === 'admin') {
    if (!isAdminEmail) {
      return {
        ok: false,
        status: 403,
        error: 'Only the authorized Instructor / Administrator account can sign in to the Admin portal.',
      };
    }
    if (!decoded.email_verified) {
      return {
        ok: false,
        status: 401,
        error: 'A verified Google account is required to sign in to the Admin portal.',
      };
    }
  }

  const targetRole: 'admin' | 'student' =
    requestedPortal === 'admin' && isAdminEmail ? 'admin' : 'student';
  const now = new Date();
  const trackLogin = Boolean(options.trackLogin);

  const existing = await db
    .select()
    .from(users)
    .where(eq(users.uid, decoded.uid))
    .limit(1);

  if (existing.length > 0) {
    if (existing[0].isSuspended) {
      return {
        ok: false,
        status: 423,
        error: 'This account has been suspended. Contact support.',
      };
    }
    const resolvedRole = options.preserveExistingRole ? existing[0].role : targetRole;
    if (trackLogin || existing[0].role !== resolvedRole) {
      const [updated] = await db
        .update(users)
        .set({
          name: existing[0].name || decoded.name || email.split('@')[0],
          role: resolvedRole,
          avatarUrl: existing[0].avatarUrl || decoded.picture || null,
          emailVerified: existing[0].emailVerified || Boolean(decoded.email_verified),
          ...(trackLogin
            ? {
                lastLoginAt: now,
                loginCount: sql`${users.loginCount} + 1`,
              }
            : {}),
          updatedAt: now,
        })
        .where(eq(users.id, existing[0].id))
        .returning();
      invalidateUserAuthCache(updated.id);
      return { ok: true, user: normalizeAuthenticatedUser(updated), isNewUser: false };
    }
    return { ok: true, user: normalizeAuthenticatedUser(existing[0]), isNewUser: false };
  }

  const byEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (byEmail.length > 0) {
    if (byEmail[0].isSuspended) {
      return {
        ok: false,
        status: 423,
        error: 'This account has been suspended. Contact support.',
      };
    }
    const resolvedRole = options.preserveExistingRole ? byEmail[0].role : targetRole;
    const [updated] = await db
      .update(users)
      .set({
        uid: decoded.uid,
        role: resolvedRole,
        emailVerified: byEmail[0].emailVerified || Boolean(decoded.email_verified),
        avatarUrl: byEmail[0].avatarUrl || decoded.picture || null,
        authProvider: byEmail[0].passwordHash ? byEmail[0].authProvider : 'google',
        ...(trackLogin
          ? {
              lastLoginAt: now,
              loginCount: sql`${users.loginCount} + 1`,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(users.id, byEmail[0].id))
      .returning();
    invalidateUserAuthCache(updated.id);
    return { ok: true, user: normalizeAuthenticatedUser(updated), isNewUser: false };
  }

  // Respect platform public registration setting for brand-new student accounts
  if (!isAdminEmail) {
    const settingsRows = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'general'))
      .limit(1);
    const allowPublicRegistration =
      (settingsRows[0]?.value as { allowPublicRegistration?: boolean } | undefined)
        ?.allowPublicRegistration !== false;
    if (!allowPublicRegistration) {
      return {
        ok: false,
        status: 423,
        error: 'New student registrations are currently paused by the administrator.',
      };
    }
  }

  const [created] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      name:
        decoded.name ||
        (requestedPortal === 'admin' && isAdminEmail
          ? 'Lead Instructor & Admin'
          : email.split('@')[0]),
      role: targetRole,
      authProvider: 'google',
      loginCount: 1,
      lastLoginAt: now,
      avatarUrl: decoded.picture || null,
      emailVerified: Boolean(decoded.email_verified),
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        uid: decoded.uid,
        role: targetRole,
        avatarUrl: decoded.picture || null,
        emailVerified: Boolean(decoded.email_verified),
        lastLoginAt: now,
        loginCount: sql`${users.loginCount} + 1`,
        updatedAt: now,
      },
    })
    .returning();

  await createNotification(
    created.id,
    'welcome',
    'Welcome to Virtual Class Studio',
    targetRole === 'admin'
      ? 'Your Instructor & Administrator account is connected via Google Sign-In.'
      : 'Your student account is active via Google Sign-In. Log in to an ongoing class session or complete your assignments.',
    targetRole === 'admin' ? '/admin' : '/student'
  );
  await logAudit(created.id, 'auth.register.google', 'user', String(created.id), {
    role: targetRole,
    provider: 'google',
  });

  return { ok: true, user: normalizeAuthenticatedUser(created), isNewUser: true };
}

export async function verifyTokenString(
  token: string
): Promise<AuthenticatedUser | null> {
  if (!token || token.length < 16) return null;

  await ensureSessionSecret();
  // 1. Check custom signed session token backed by PostgreSQL user_sessions
  const parsed = verifySignedTokenStructure(token);
  if (parsed) {
    try {
      const tokenHash = hashToken(token);
      const cache = getSessionCache();
      const nowMs = Date.now();
      const cached = cache.get(tokenHash);
      if (cached && nowMs < cached.expiresAtMs) {
        return cached.user;
      }

      const rows = await db
        .select({ user: users, session: userSessions })
        .from(userSessions)
        .innerJoin(users, eq(userSessions.userId, users.id))
        .where(
          and(
            eq(userSessions.tokenHash, tokenHash),
            isNull(userSessions.revokedAt),
            gt(userSessions.expiresAt, new Date())
          )
        )
        .limit(1);

      if (rows.length > 0 && !rows[0].user.isSuspended) {
        const normalized = normalizeAuthenticatedUser(rows[0].user);
        const sessionExp = rows[0].session.expiresAt.getTime();
        cache.set(tokenHash, {
          user: normalized,
          expiresAtMs: Math.min(nowMs + SESSION_CACHE_TTL_MS, sessionExp),
        });
        if (cache.size > 500) {
          const firstKey = cache.keys().next().value;
          if (firstKey) cache.delete(firstKey);
        }
        return normalized;
      }
      cache.delete(tokenHash);
      return null;
    } catch (error) {
      console.error('Session lookup failed:', error);
      return null;
    }
  }

  // 2. Only pass 3-part JWTs to Firebase Auth ID Token verification (never 2-part custom session tokens)
  if (!JWT_FORMAT_REGEX.test(token)) {
    return null;
  }
  const res = await authenticateFirebaseIdToken(token, {
    trackLogin: false,
    preserveExistingRole: true,
  });
  return res.ok ? res.user : null;
}

export async function authenticateRequest(req: NextRequest): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return verifyTokenString(token);
  }

  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!cookieToken) return null;

  // CSRF defense for cookie-authenticated state-changing requests
  const method = req.method.toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const origin = req.headers.get('origin');
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    const xRequestedWith = req.headers.get('x-requested-with');
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host && xRequestedWith !== 'XMLHttpRequest') {
          return null;
        }
      } catch {
        return null;
      }
    }
  }

  return verifyTokenString(cookieToken);
}

export function sanitizeUser(user: AuthenticatedUser) {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name,
    role: user.role as 'admin' | 'instructor' | 'student',
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    timezone: user.timezone,
    emailVerified: user.emailVerified,
    isSuspended: user.isSuspended,
    authProvider: user.authProvider,
    loginCount: user.loginCount,
    lastLoginAt: user.lastLoginAt,
    notificationPrefs: user.notificationPrefs,
    createdAt: user.createdAt,
  };
}

export function sanitizeUserForAdmin(user: AuthenticatedUser) {
  const hasPassword = Boolean(user.passwordHash);
  const credentialSummary = hasPassword
    ? 'Bcrypt Hash Protected'
    : user.authProvider === 'google'
    ? 'Google OAuth Token'
    : user.authProvider === 'access_code'
    ? 'Secret Access Code'
    : 'Passwordless';

  return {
    ...sanitizeUser(user),
    hasPassword,
    credentialSummary,
  };
}

export async function getUserEntitlements(userId: number) {
  try {
    const cache = getEntitlementsCache();
    const nowMs = Date.now();
    const cached = cache.get(userId);
    if (cached && nowMs < cached.expiresAtMs) {
      return cached.data;
    }

    const [activeSubs, freePlans, activeClassroomRows, storageRows] = await Promise.all([
      db
        .select({
          subscription: userSubscriptions,
          plan: subscriptionPlans,
        })
        .from(userSubscriptions)
        .innerJoin(subscriptionPlans, eq(userSubscriptions.planId, subscriptionPlans.id))
        .where(
          and(
            eq(userSubscriptions.userId, userId),
            eq(userSubscriptions.status, 'active')
          )
        )
        .orderBy(desc(userSubscriptions.createdAt))
        .limit(1),
      db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.slug, 'free'))
        .limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(classrooms)
        .where(
          and(
            eq(classrooms.instructorId, userId),
            sql`${classrooms.status} IN ('scheduled', 'live', 'paused')`
          )
        ),
      db
        .select({ bytes: sql<number>`coalesce(sum(${resources.sizeBytes}), 0)::bigint` })
        .from(resources)
        .innerJoin(classrooms, eq(resources.classroomId, classrooms.id))
        .where(eq(classrooms.instructorId, userId)),
    ]);

    const plan = activeSubs[0]?.plan || freePlans[0];
    const subscription = activeSubs[0]?.subscription || null;
    const storageUsedMb =
      Math.round((Number(storageRows[0]?.bytes || 0) / (1024 * 1024)) * 100) / 100;

    const result: EntitlementsResult = {
      plan: plan || {
        id: 0,
        slug: 'free',
        name: 'Free',
        tagline: 'Starter free tier',
        priceMonthlyCents: 0,
        priceAnnualCents: 0,
        currency: 'USD',
        maxStudentsPerClassroom: 10,
        maxActiveClassrooms: 2,
        maxSimultaneousSessions: 1,
        storageLimitMb: 100,
        maxUploadSizeMb: 10,
        maxInstructors: 1,
        features: [],
        isActive: true,
        updatedAt: new Date(),
      },
      subscription,
      usage: {
        activeClassrooms: activeClassroomRows[0]?.count || 0,
        storageUsedMb,
      },
    };

    cache.set(userId, { data: result, expiresAtMs: nowMs + ENTITLEMENTS_CACHE_TTL_MS });
    if (cache.size > 500) {
      const firstKey = cache.keys().next().value;
      if (firstKey !== undefined) cache.delete(firstKey);
    }

    return result;
  } catch (error) {
    throw new Error('Failed to load subscription entitlements.', { cause: error });
  }
}

export async function logAudit(
  actorId: number | null,
  action: string,
  targetType?: string,
  targetId?: string,
  details: Record<string, unknown> = {}
) {
  try {
    await db.insert(auditLogs).values({
      actorId,
      action,
      targetType: targetType || null,
      targetId: targetId || null,
      details,
    });
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

export async function createNotification(
  userId: number,
  type: string,
  title: string,
  message: string,
  link?: string
) {
  try {
    const [row] = await db
      .insert(notifications)
      .values({
        userId,
        type,
        title,
        message,
        link: link || null,
      })
      .returning();
    if (row) {
      getRealtimeHub().sendToUser(userId, 'notification:new', { notification: row });
    }
    return row;
  } catch (err) {
    console.error('Notification insert error:', err);
    return null;
  }
}

export async function notifyPrimaryAdmin(
  type: string,
  title: string,
  message: string,
  link = '/admin',
  skipUserId?: number
) {
  try {
    const [adminRow] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, AUTHORIZED_ADMIN_EMAIL))
      .limit(1);
    if (!adminRow || (skipUserId && adminRow.id === skipUserId)) return null;
    return await createNotification(adminRow.id, type, title, message, link);
  } catch (err) {
    console.error('Notify primary admin error:', err);
    return null;
  }
}
