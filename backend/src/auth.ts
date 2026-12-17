import jwt from 'jsonwebtoken';
import { db } from './db';
import { env } from './env';
import { forbidden, parseCookies, unauthorized } from './lib/http';
import type { Ctx, Step } from './lib/router';

export type Role = 'PARTNER' | 'REVIEWER' | 'ADMIN' | 'SUPER_ADMIN';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  partnerId: number | null;
  tenantId: number | null;
  assignedPartnerIds: number[];
}

export const COOKIE = 'cs_session';
export const SESSION_SECONDS = 8 * 60 * 60;

export const signToken = (userId: number) => jwt.sign({ sub: String(userId) }, env.jwtSecret, { expiresIn: SESSION_SECONDS });

/** Reads the session from `Authorization: Bearer <token>` (Next.js server) or the session cookie. */
function tokenOf(ctx: Ctx) {
  const header = ctx.req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return parseCookies(ctx.req.headers.cookie)[COOKIE];
}

/** Loads the signed-in user, or answers 401. */
export const auth: Step = async (ctx) => {
  const token = tokenOf(ctx);
  if (!token) throw unauthorized();
  let userId: number;
  try {
    userId = Number((jwt.verify(token, env.jwtSecret) as jwt.JwtPayload).sub);
  } catch {
    throw unauthorized('Your session has expired. Please sign in again.');
  }
  const cached = userCache.get(userId);
  if (cached && cached.expires > Date.now()) {
    ctx.user = cached.user;
    return;
  }
  const user = await db.maybe(
    `SELECT u.id, u.email, u.name, u.role, u.partner_id, u.tenant_id, u.active, t.status AS tenant_status
       FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`,
    [userId],
  );
  if (!user) throw unauthorized();
  if (!user.active) throw unauthorized('This account has been deactivated.');
  if (user.tenantId && user.tenantStatus && user.tenantStatus !== 'Active') {
    throw unauthorized('This company workspace has been suspended.');
  }
  const assignedPartnerIds =
    user.role === 'REVIEWER'
      ? (await db.many<{ partnerId: number }>('SELECT partner_id FROM reviewer_partners WHERE reviewer_id = $1 ORDER BY partner_id', [user.id])).map(
          (r) => r.partnerId,
        )
      : [];
  ctx.user = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    partnerId: user.partnerId,
    tenantId: user.tenantId,
    assignedPartnerIds,
  };
  userCache.set(userId, { user: ctx.user, expires: Date.now() + USER_CACHE_MS });
};

/**
 * Signed-in users are remembered for 30 seconds so each API call does not query the database
 * just to check the session. Admin changes to a user clear their entry immediately.
 */
const USER_CACHE_MS = 30_000;
const userCache = new Map<number, { user: AuthUser; expires: number }>();
export const forgetUser = (userId: number) => userCache.delete(userId);

export const role =
  (...roles: Role[]): Step =>
  (ctx) => {
    if (!ctx.user || !roles.includes(ctx.user.role)) throw forbidden();
  };

/** Partners may only touch their own organisation's records; reviewers only their assigned partners; admins see all. */
export function assertPartnerAccess(user: AuthUser, partnerId: number) {
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return;
  if (user.role === 'REVIEWER') {
    if (!user.assignedPartnerIds.includes(partnerId)) throw forbidden();
    return;
  }
  if (user.partnerId !== partnerId) throw forbidden();
}

export function ownPartnerId(user: AuthUser): number {
  if (user.role !== 'PARTNER' || !user.partnerId) throw forbidden('Only partner users can do this.');
  return user.partnerId;
}

export function ownTenantId(user: AuthUser): number {
  if (!user.tenantId) throw forbidden('No company workspace is assigned to this account.');
  return user.tenantId;
}
