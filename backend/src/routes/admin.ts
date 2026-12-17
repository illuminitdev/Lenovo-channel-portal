import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db';
import { auth, forgetUser, role } from '../auth';
import { badRequest, conflict, forbidden, notFound } from '../lib/http';
import { Router } from '../lib/router';
import { audit } from '../services/audit';
import { sendAccessDecisionEmail, sendLoginInviteEmail, sendPartnerWelcomeEmail } from '../services/email';
import { removeStored, saveOptionalSingleUpload } from '../services/files';
import { round2 } from '../services/rules';
import { DEFAULT_SETTINGS, saveSettings, settings } from '../services/settings';

/** Unified administration: workspaces, access requests, users, partner organisations and per-workspace settings. */
export const adminRoutes = new Router();
const admin = [auth, role('ADMIN')] as const;

const ROLES = ['PARTNER', 'REVIEWER', 'ADMIN', 'SUPER_ADMIN'] as const;
const isAdminOrSuper = (r: string) => r === 'ADMIN' || r === 'SUPER_ADMIN';
const password = z.string().min(8, 'Password must be at least 8 characters.').max(200);
const optionalPassword = z
  .string()
  .optional()
  .transform((v) => v?.trim() || undefined)
  .refine((v) => !v || (v.length >= 8 && v.length <= 200), 'Password must be at least 8 characters.');

const TEMP_PASS_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
function generateTemporaryPassword(length = 12) {
  return Array.from({ length }, () => TEMP_PASS_CHARS[crypto.randomInt(TEMP_PASS_CHARS.length)]).join('');
}

const activeSuperAdmins = async (excludeId: number) =>
  (await db.one(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'SUPER_ADMIN' AND active AND id <> $1`, [excludeId])).n as number;

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'workspace'
  );
}

async function uniqueSlug(baseName: string) {
  const base = slugify(baseName);
  let candidate = base;
  let n = 2;
  while (await db.maybe('SELECT id FROM tenants WHERE slug = $1', [candidate])) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

async function defaultTenantId() {
  return (await db.one<{ id: number }>('SELECT id FROM tenants ORDER BY id LIMIT 1')).id;
}

async function adminTenantId(me: { tenantId: number | null }) {
  return me.tenantId ?? (await defaultTenantId());
}

/** Partner users must belong to an organisation; reviewers belong to the portal; admins have no partner restriction. */
async function resolveLinks(roleName: string, partnerId: number | null | undefined, tenantId: number) {
  if (isAdminOrSuper(roleName)) return { tenantId, partnerId: null };
  if (roleName === 'REVIEWER') return { tenantId, partnerId: null };
  if (!partnerId) throw badRequest('Choose the partner organisation for this user.');
  if (!(await db.maybe('SELECT id FROM partners WHERE id = $1 AND tenant_id = $2', [partnerId, tenantId]))) {
    throw badRequest('Unknown partner organisation.');
  }
  return { tenantId, partnerId };
}

// ---------- Overview ----------

adminRoutes.get('/overview', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const page = Math.max(1, Number(ctx.query.get('page')) || 1);
  const limit = 10;
  const offset = (page - 1) * limit;

  const [workspaces, pendingRequests, users, partners, funding, claims, recent, totalRecent] = await Promise.all([
    db.one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'Active')::int AS active FROM tenants WHERE id = $1`, [tenantId]),
    db.one(`SELECT COUNT(*)::int AS n FROM tenant_access_requests WHERE status = 'Pending' AND tenant_id = $1`, [tenantId]),
    db.one(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE active)::int AS active, COUNT(*) FILTER (WHERE NOT active)::int AS inactive,
              COUNT(*) FILTER (WHERE role = 'PARTNER')::int AS partner, COUNT(*) FILTER (WHERE role = 'REVIEWER')::int AS reviewer,
              COUNT(*) FILTER (WHERE role = 'ADMIN')::int AS admin,
              COUNT(*) FILTER (WHERE last_login_at > now() - interval '7 days')::int AS active_this_week
         FROM users
        WHERE tenant_id = $1 AND role IN ('PARTNER', 'REVIEWER')`,
      [tenantId],
    ),
    db.one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'Active')::int AS active FROM partners WHERE tenant_id = $1`, [tenantId]),
    db.one(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE f.status = 'Submitted')::int AS submitted,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'Approved'), 0) AS approved_amount
         FROM funding_requests f
         JOIN partners p ON p.id = f.partner_id
        WHERE p.tenant_id = $1`,
      [tenantId],
    ),
    db.one(
      `SELECT COUNT(*) FILTER (WHERE cl.status = 'Submitted')::int AS submitted,
              COALESCE(SUM(cl.amount) FILTER (WHERE cl.status = 'Approved'), 0) AS approved_amount,
              COALESCE(SUM(cl.amount) FILTER (WHERE cl.paid_at IS NOT NULL), 0) AS paid_amount
         FROM claims cl
         JOIN campaigns c ON c.id = cl.campaign_id
         JOIN funding_requests f ON f.id = c.funding_id
         JOIN partners p ON p.id = f.partner_id
        WHERE p.tenant_id = $1`,
      [tenantId],
    ),
    db.many(
      `SELECT a.id, a.entity, a.action, a.note, a.created_at,
              t.name AS tenant_name,
              COALESCE(u.name, ar.name, CASE WHEN a.user_id IS NULL THEN 'System' ELSE 'Deleted user' END) AS by
         FROM audit_log a
         LEFT JOIN users u ON u.id = a.user_id
         LEFT JOIN tenant_access_requests ar ON a.entity = 'access_request' AND ar.id = a.entity_id
         LEFT JOIN tenants t ON t.id = a.tenant_id
        WHERE a.tenant_id = $1
        ORDER BY a.created_at DESC, a.id DESC LIMIT $2 OFFSET $3`,
      [tenantId, limit, offset],
    ),
    db.one(`SELECT COUNT(*)::int AS n FROM audit_log WHERE tenant_id = $1`, [tenantId]),
  ]);

  const total = totalRecent.n as number;
  return {
    workspaces: { total: workspaces.total, active: workspaces.active, suspended: workspaces.total - workspaces.active },
    pendingRequests: pendingRequests.n as number,
    users: {
      total: users.total,
      active: users.active,
      inactive: users.inactive,
      byRole: { PARTNER: users.partner, REVIEWER: users.reviewer, ADMIN: users.admin },
      activeThisWeek: users.activeThisWeek,
    },
    partners: { total: partners.total, active: partners.active, invited: partners.total - partners.active },
    funding: { total: funding.total, submitted: funding.submitted, approvedAmount: round2(Number(funding.approvedAmount)) },
    claims: { submitted: claims.submitted, approvedAmount: round2(Number(claims.approvedAmount)), paidAmount: round2(Number(claims.paidAmount)) },
    recent,
    pagination: {
      page,
      pageSize: limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
});

// ---------- Workspaces ----------

adminRoutes.get('/workspaces', ...admin, () =>
  db.many(
    `SELECT t.*,
            (SELECT COUNT(*) FROM partners p WHERE p.tenant_id = t.id)::int AS partner_count,
            (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.role = 'REVIEWER')::int AS reviewer_count,
            (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id)::int AS user_count
       FROM tenants t ORDER BY t.name`,
  ),
);

adminRoutes.get('/workspaces/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const ws = await db.maybe('SELECT * FROM tenants WHERE id = $1', [id]);
  if (!ws) throw notFound('Workspace not found.');
  const [partners, users, funding] = await Promise.all([
    db.many(
      `SELECT p.*, (SELECT COUNT(*) FROM users u WHERE u.partner_id = p.id)::int AS user_count
         FROM partners p WHERE p.tenant_id = $1 ORDER BY p.code`,
      [id],
    ),
    db.many(
      `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at, p.name AS partner_name
         FROM users u LEFT JOIN partners p ON p.id = u.partner_id
        WHERE u.tenant_id = $1 ORDER BY u.role, u.name`,
      [id],
    ),
    db.one(
      `SELECT COUNT(*)::int AS n FROM funding_requests f JOIN partners p ON p.id = f.partner_id WHERE p.tenant_id = $1`,
      [id],
    ),
  ]);
  return { ...ws, fundingCount: funding.n, partners, users };
});

const WorkspaceBody = z.object({
  name: z.string().trim().min(1, 'Workspace name is required.').max(80),
  status: z.enum(['Active', 'Suspended']).default('Active'),
});

adminRoutes.post('/workspaces', ...admin, async (ctx) => {
  const b = WorkspaceBody.parse(await ctx.json());
  if (await db.maybe('SELECT id FROM tenants WHERE lower(name) = lower($1)', [b.name])) {
    throw conflict('A workspace with this name already exists.');
  }
  const slug = await uniqueSlug(b.name);
  const ws = await db.one('INSERT INTO tenants (name, slug, status) VALUES ($1, $2, $3) RETURNING *', [b.name, slug, b.status]);
  await audit({ userId: ctx.me.id, tenantId: ws.id, entity: 'tenant', entityId: ws.id, action: 'Workspace created', note: b.name });
  ctx.status = 201;
  return ws;
});

adminRoutes.put('/workspaces/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const existing = await db.maybe('SELECT id, status FROM tenants WHERE id = $1', [id]);
  if (!existing) throw notFound('Workspace not found.');
  const b = WorkspaceBody.parse(await ctx.json());
  const clash = await db.maybe('SELECT id FROM tenants WHERE lower(name) = lower($1) AND id <> $2', [b.name, id]);
  if (clash) throw conflict('A workspace with this name already exists.');

  await db.run('UPDATE tenants SET name = $1, status = $2 WHERE id = $3', [b.name, b.status, id]);
  const wsUsers = await db.many<{ id: number }>('SELECT id FROM users WHERE tenant_id = $1', [id]);
  for (const u of wsUsers) forgetUser(u.id);

  await audit({
    userId: ctx.me.id,
    tenantId: id,
    entity: 'tenant',
    entityId: id,
    action: existing.status !== b.status ? `Workspace ${b.status.toLowerCase()}` : 'Workspace updated',
    note: b.name,
  });
  return { ok: true };
});

// ---------- Access requests ----------

adminRoutes.get('/requests/count', ...admin, async () => {
  const row = await db.one(`SELECT COUNT(*)::int AS count FROM tenant_access_requests WHERE status = 'Pending'`);
  return { count: row.count as number };
});

adminRoutes.get('/requests', ...admin, () =>
  db.many(
    `SELECT r.id, r.name, r.email, r.requested_role, r.company_name, r.status, r.decision_note, r.decided_at,
            r.tenant_id, r.created_at, u.name AS decided_by_name, t.name AS tenant_name
       FROM tenant_access_requests r
       LEFT JOIN users u ON u.id = r.decided_by
       LEFT JOIN tenants t ON t.id = r.tenant_id
      ORDER BY CASE WHEN r.status = 'Pending' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC`,
  ),
);

const RequestDecision = z.object({
  decision: z.enum(['Approved', 'Rejected']),
  note: z.string().trim().max(500).default(''),
  partnerIds: z.array(z.number().int().positive()).optional().default([]),
});

adminRoutes.post('/requests/:id/decision', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const req = await db.maybe('SELECT * FROM tenant_access_requests WHERE id = $1', [id]);
  if (!req) throw notFound('Access request not found.');
  if (req.status !== 'Pending') throw conflict('Only pending requests can be decided.');

  const { decision, note, partnerIds } = RequestDecision.parse(await ctx.json());
  if (decision === 'Rejected' && !note) throw badRequest('Provide a reason for rejecting this request.');

  if (decision === 'Approved') {
    if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [req.email])) {
      throw conflict('A user with this email already exists.');
    }
    const tenantId = req.tenantId as number;
    const tenant = await db.maybe('SELECT id, name FROM tenants WHERE id = $1', [tenantId]);
    if (!tenant) throw badRequest('Target workspace no longer exists.');

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    let createdUserId = 0;

    await db.tx(async (tx) => {
      let partnerId: number | null = null;
      if (req.requestedRole === 'PARTNER') {
        const companyName = (req.companyName || `${req.name}'s organisation`).trim();
        const existingPartner = await tx.maybe(
          'SELECT id FROM partners WHERE tenant_id = $1 AND lower(name) = lower($2)',
          [tenantId, companyName],
        );
        if (existingPartner) {
          partnerId = existingPartner.id as number;
        } else {
          const next = (
            await tx.one(`SELECT COALESCE(MAX(CAST(SPLIT_PART(code, '-', 2) AS INTEGER)), 0) + 1 AS n FROM partners WHERE tenant_id = $1`, [
              tenantId,
            ])
          ).n;
          const createdPartner = await tx.one(
            `INSERT INTO partners (tenant_id, code, name, contact, email, focus, segment, owner, status, annual_budget, goal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
            [
              tenantId,
              `BP-${String(next).padStart(3, '0')}`,
              companyName,
              req.name,
              req.email.toLowerCase(),
              'ThinkPad workplace',
              'Growth',
              ctx.me.name,
              'Active',
              settings(tenantId).defaultAnnualBudget,
              'Run one joint campaign and complete team enablement this quarter.',
            ],
          );
          partnerId = createdPartner.id as number;
        }
      }

      const createdUser = await tx.one(
        `INSERT INTO users (email, password_hash, name, role, partner_id, tenant_id, active)
         VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING id`,
        [req.email.toLowerCase(), passwordHash, req.name, req.requestedRole, partnerId, tenantId],
      );
      createdUserId = createdUser.id as number;

      await tx.run(
        `UPDATE tenant_access_requests
            SET status = 'Approved', decision_note = $1, decided_by = $2, decided_at = now()
          WHERE id = $3`,
        [note || null, ctx.me.id, req.id],
      );
    });

    if (createdUserId && req.requestedRole === 'REVIEWER') {
      await syncReviewerPartners(createdUserId, req.requestedRole, partnerIds, tenantId);
    }

    await audit({
      userId: ctx.me.id,
      tenantId,
      entity: 'access_request',
      entityId: req.id,
      action: `Access approved (${req.requestedRole})`,
      fromStatus: 'Pending',
      toStatus: 'Approved',
      note: `${req.companyName || tenant.name} · ${req.email}`,
    });
    await sendLoginInviteEmail({
      to: req.email,
      name: req.name,
      role: req.requestedRole,
      partnerName: req.companyName,
      temporaryPassword,
    });
    return { ok: true };
  }

  await db.run(
    `UPDATE tenant_access_requests
        SET status = 'Rejected', decision_note = $1, decided_by = $2, decided_at = now()
      WHERE id = $3`,
    [note, ctx.me.id, req.id],
  );
  await audit({
    userId: ctx.me.id,
    tenantId: req.tenantId ?? null,
    entity: 'access_request',
    entityId: req.id,
    action: `Access rejected (${req.requestedRole})`,
    fromStatus: 'Pending',
    toStatus: 'Rejected',
    note: `${req.email} — ${note}`,
  });
  await sendAccessDecisionEmail({
    to: req.email,
    name: req.name,
    role: req.requestedRole,
    partnerName: req.companyName,
    decision: 'Rejected',
    note,
  });
  return { ok: true };
});

// ---------- Users ----------

const USER_SELECT = `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at,
                            p.id AS partner_id, p.name AS partner_name, p.code AS partner_code,
                            t.id AS tenant_id, t.name AS tenant_name,
                            COALESCE((SELECT json_agg(json_build_object('id', rp_p.id, 'name', rp_p.name, 'code', rp_p.code) ORDER BY rp_p.name)
                                        FROM reviewer_partners rp
                                        JOIN partners rp_p ON rp_p.id = rp.partner_id
                                       WHERE rp.reviewer_id = u.id), '[]'::json) AS assigned_partners
                       FROM users u
                       LEFT JOIN partners p ON p.id = u.partner_id
                       LEFT JOIN tenants t ON t.id = u.tenant_id`;

const userOut = (u: Record<string, any>) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active,
  partner: u.partnerId ? { id: u.partnerId, name: u.partnerName, code: u.partnerCode } : null,
  assignedPartners: (u.assignedPartners ?? []) as { id: number; name: string; code: string }[],
  tenant: u.tenantId ? { id: u.tenantId, name: u.tenantName } : null,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

async function syncReviewerPartners(reviewerId: number, roleName: string, partnerIds: number[], tenantId: number) {
  await db.run('DELETE FROM reviewer_partners WHERE reviewer_id = $1', [reviewerId]);
  if (roleName !== 'REVIEWER' || !partnerIds.length) return;
  const unique = [...new Set(partnerIds)];
  await db.run(
    `INSERT INTO reviewer_partners (reviewer_id, partner_id)
     SELECT $1, id FROM partners WHERE id = ANY($2::int[]) AND tenant_id = $3
     ON CONFLICT DO NOTHING`,
    [reviewerId, unique, tenantId],
  );
}

adminRoutes.get('/users', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  return (await db.many(`${USER_SELECT} WHERE u.tenant_id = $1 AND u.role IN ('PARTNER', 'REVIEWER') ORDER BY u.role, u.name`, [tenantId])).map(userOut);
});

adminRoutes.get('/users/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const u = await db.maybe(`${USER_SELECT} WHERE u.id = $1 AND (u.id = $2 OR (u.tenant_id = $3 AND u.role IN ('PARTNER', 'REVIEWER')))`, [id, ctx.me.id, tenantId]);
  if (!u) throw notFound('User not found.');
  return userOut(u);
});

const NewUser = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  role: z.enum(ROLES),
  partnerId: z.number().int().nullable().optional(),
  partnerIds: z.array(z.number().int().positive()).optional().default([]),
  password: optionalPassword,
});

adminRoutes.post('/users', ...admin, async (ctx) => {
  const b = NewUser.parse(await ctx.json());
  if (b.role === 'SUPER_ADMIN') throw badRequest('Super Admin accounts cannot be created from the portal.');
  if (b.role === 'ADMIN' && ctx.me.role !== 'SUPER_ADMIN') throw badRequest('Only a Super Admin can create Lenovo Admin accounts.');
  if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email])) {
    throw conflict('A user with this email already exists.');
  }
  const adminTid = await adminTenantId(ctx.me);
  const { tenantId, partnerId } = await resolveLinks(b.role, b.partnerId, adminTid);
  const temporaryPassword = b.password ?? generateTemporaryPassword();
  const user = await db.one('INSERT INTO users (name, email, role, partner_id, tenant_id, password_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [
    b.name,
    b.email,
    b.role,
    partnerId,
    tenantId,
    await bcrypt.hash(temporaryPassword, 10),
  ]);
  await syncReviewerPartners(user.id, b.role, b.partnerIds, tenantId);
  await audit({ userId: ctx.me.id, tenantId, entity: 'user', entityId: user.id, action: `User created (${b.role})`, note: b.email });
  const partnerRow = partnerId ? await db.maybe('SELECT name FROM partners WHERE id = $1', [partnerId]) : null;
  const emailResult = await sendLoginInviteEmail({
    to: b.email,
    name: b.name,
    role: b.role,
    partnerName: partnerRow?.name ?? null,
    temporaryPassword,
  });
  ctx.status = 201;
  return { id: user.id, emailSent: emailResult.sent };
});

const EditUser = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  role: z.enum(ROLES),
  partnerId: z.number().int().nullable().optional(),
  partnerIds: z.array(z.number().int().positive()).optional().default([]),
  active: z.boolean(),
});

adminRoutes.put('/users/:id', ...admin, async (ctx) => {
  const adminTid = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe('SELECT id, role, active, tenant_id FROM users WHERE id = $1', [id]);
  if (!existing || (existing.id !== ctx.me.id && existing.tenantId !== adminTid)) throw notFound('User not found.');
  const b = EditUser.parse(await ctx.json());
  if (b.role === 'SUPER_ADMIN' && existing.role !== 'SUPER_ADMIN') throw badRequest('Cannot promote users to Super Admin.');
  if (existing.role === 'SUPER_ADMIN' && existing.id !== ctx.me.id) throw badRequest('Super Admin accounts cannot be modified by other users.');
  if (existing.role === 'ADMIN' && existing.id !== ctx.me.id && ctx.me.role !== 'SUPER_ADMIN') {
    throw badRequest('Only a Super Admin can manage Lenovo Admin accounts.');
  }
  if (existing.role !== 'ADMIN' && b.role === 'ADMIN' && ctx.me.role !== 'SUPER_ADMIN') {
    throw badRequest('Only a Super Admin can promote users to Lenovo Admin.');
  }
  const clash = await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email]);
  if (clash && clash.id !== id) throw conflict('A user with this email already exists.');
  if (id === ctx.me.id && (!b.active || b.role !== existing.role)) throw badRequest('You cannot deactivate or demote your own account.');
  if (existing.role === 'SUPER_ADMIN' && (b.role !== 'SUPER_ADMIN' || !b.active) && (await activeSuperAdmins(id)) === 0) {
    throw badRequest('At least one active Super Admin is required.');
  }
  const { tenantId, partnerId } = await resolveLinks(b.role, b.partnerId, adminTid);
  await db.run('UPDATE users SET name=$1, email=$2, role=$3, active=$4, partner_id=$5, tenant_id=$6 WHERE id=$7', [
    b.name,
    b.email,
    b.role,
    b.active,
    partnerId,
    tenantId,
    id,
  ]);
  await syncReviewerPartners(id, b.role, b.partnerIds, tenantId);
  forgetUser(id);
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'user',
    entityId: id,
    action: existing.active !== b.active ? (b.active ? 'User reactivated' : 'User deactivated') : 'User updated',
    note: b.email,
  });
  return { ok: true };
});

adminRoutes.post('/users/:id/password', ...admin, async (ctx) => {
  const adminTid = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const user = await db.maybe('SELECT email, role, tenant_id FROM users WHERE id = $1', [id]);
  if (!user || (id !== ctx.me.id && user.tenantId !== adminTid)) throw notFound('User not found.');
  if (isAdminOrSuper(user.role) && id !== ctx.me.id && ctx.me.role !== 'SUPER_ADMIN') {
    throw badRequest('Only a Super Admin can reset an Admin password.');
  }
  const b = z.object({ password }).parse(await ctx.json());
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(b.password, 10), id]);
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'Password reset', note: user.email });
  return { ok: true };
});

adminRoutes.post('/users/:id/invite', ...admin, async (ctx) => {
  const adminTid = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const user = await db.maybe(
    `SELECT u.id, u.name, u.email, u.role, u.active, u.tenant_id, p.name AS partner_name
       FROM users u
       LEFT JOIN partners p ON p.id = u.partner_id
      WHERE u.id = $1`,
    [id],
  );
  if (!user || user.tenantId !== adminTid) throw notFound('User not found.');
  if (isAdminOrSuper(user.role) && id !== ctx.me.id && ctx.me.role !== 'SUPER_ADMIN') {
    throw badRequest('Only a Super Admin can send an invite to an Admin.');
  }
  if (!user.active) throw badRequest('Unpause this user before sending a login invite.');
  const temporaryPassword = generateTemporaryPassword();
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(temporaryPassword, 10), id]);
  const result = await sendLoginInviteEmail({
    to: user.email,
    name: user.name,
    role: user.role,
    partnerName: user.partnerName ?? null,
    temporaryPassword,
  });
  if (!result.sent) throw badRequest(result.error || 'Could not send invite email.');
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'Invite email sent', note: user.email });
  return { ok: true };
});

adminRoutes.delete('/users/:id', ...admin, async (ctx) => {
  const adminTid = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const user = await db.maybe('SELECT email, role, active, tenant_id FROM users WHERE id = $1', [id]);
  if (!user || user.tenantId !== adminTid) throw notFound('User not found.');
  if (id === ctx.me.id) throw badRequest('You cannot delete your own account.');
  if (user.role === 'SUPER_ADMIN') throw badRequest('Super Admin accounts cannot be deleted.');
  if (user.role === 'ADMIN' && ctx.me.role !== 'SUPER_ADMIN') {
    throw badRequest('Only a Super Admin can delete Lenovo Admin accounts.');
  }
  await db.run('DELETE FROM users WHERE id = $1', [id]);
  forgetUser(id);
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'User deleted', note: user.email });
  return { ok: true };
});

adminRoutes.post('/users/:id/status', ...admin, async (ctx) => {
  const adminTid = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const user = await db.maybe('SELECT email, role, active, tenant_id FROM users WHERE id = $1', [id]);
  if (!user || user.tenantId !== adminTid) throw notFound('User not found.');
  if (id === ctx.me.id) throw badRequest('You cannot pause your own account.');
  if (user.role === 'SUPER_ADMIN') throw badRequest('Super Admin accounts cannot be paused.');
  if (user.role === 'ADMIN' && ctx.me.role !== 'SUPER_ADMIN') {
    throw badRequest('Only a Super Admin can pause or activate Lenovo Admin accounts.');
  }
  const { active } = z.object({ active: z.boolean() }).parse(await ctx.json());
  await db.run('UPDATE users SET active = $1 WHERE id = $2', [active, id]);
  forgetUser(id);
  await audit({
    userId: ctx.me.id,
    tenantId: user.tenantId,
    entity: 'user',
    entityId: id,
    action: active ? 'User reactivated' : 'User paused',
    note: user.email,
  });
  return { ok: true };
});

adminRoutes.post('/users/:id/clear-records', ...admin, async (ctx) => {
  if (ctx.me.role !== 'SUPER_ADMIN') throw forbidden('Only Super Admin can clear portal records.');
  const id = ctx.param('id');
  const adminUser = await db.maybe('SELECT id, email, role, tenant_id FROM users WHERE id = $1', [id]);
  if (!adminUser || adminUser.role !== 'ADMIN') throw notFound('Customer admin not found.');

  const targetTenantId = (adminUser.tenantId as number | null) ?? (await defaultTenantId());
  await db.tx(async (tx) => {
    await tx.run(`DELETE FROM tenant_access_requests WHERE tenant_id = $1`, [targetTenantId]);
    await tx.run(`DELETE FROM audit_log WHERE tenant_id = $1`, [targetTenantId]);
    await tx.run(`DELETE FROM points_entries WHERE partner_id IN (SELECT id FROM partners WHERE tenant_id = $1)`, [targetTenantId]);
    await tx.run(`DELETE FROM benefit_requests WHERE partner_id IN (SELECT id FROM partners WHERE tenant_id = $1)`, [targetTenantId]);
    await tx.run(
      `DELETE FROM claims WHERE campaign_id IN (
         SELECT c.id FROM campaigns c JOIN funding_requests f ON f.id = c.funding_id JOIN partners p ON p.id = f.partner_id WHERE p.tenant_id = $1
       )`,
      [targetTenantId],
    );
    await tx.run(
      `DELETE FROM campaign_files WHERE campaign_id IN (
         SELECT c.id FROM campaigns c JOIN funding_requests f ON f.id = c.funding_id JOIN partners p ON p.id = f.partner_id WHERE p.tenant_id = $1
       )`,
      [targetTenantId],
    );
    await tx.run(
      `DELETE FROM campaigns WHERE funding_id IN (
         SELECT f.id FROM funding_requests f JOIN partners p ON p.id = f.partner_id WHERE p.tenant_id = $1
       )`,
      [targetTenantId],
    );
    await tx.run(`DELETE FROM funding_requests WHERE partner_id IN (SELECT id FROM partners WHERE tenant_id = $1)`, [targetTenantId]);
    await tx.run(`DELETE FROM kit_customisations WHERE partner_id IN (SELECT id FROM partners WHERE tenant_id = $1)`, [targetTenantId]);
    await tx.run(`DELETE FROM learning_progress WHERE user_id IN (SELECT id FROM users WHERE tenant_id = $1 AND role IN ('PARTNER', 'REVIEWER'))`, [targetTenantId]);
    await tx.run(`DELETE FROM reviewer_partners WHERE partner_id IN (SELECT id FROM partners WHERE tenant_id = $1)`, [targetTenantId]);
    await tx.run(`DELETE FROM users WHERE tenant_id = $1 AND role IN ('PARTNER', 'REVIEWER')`, [targetTenantId]);
    await tx.run(`DELETE FROM partners WHERE tenant_id = $1`, [targetTenantId]);
  });
  await audit({ userId: ctx.me.id, tenantId: targetTenantId, entity: 'user', entityId: id, action: 'Portal records cleared', note: adminUser.email });
  return { ok: true };
});

// ---------- Partner organisations ----------

adminRoutes.get('/partners', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  return db.many(
    `SELECT p.*, t.name AS tenant_name,
            (SELECT COUNT(*) FROM users u WHERE u.partner_id = p.id)::int AS user_count,
            (SELECT COUNT(*) FROM funding_requests f WHERE f.partner_id = p.id)::int AS funding_count
       FROM partners p LEFT JOIN tenants t ON t.id = p.tenant_id
      WHERE p.tenant_id = $1
      ORDER BY p.code`,
    [tenantId],
  );
});

adminRoutes.get('/partners/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const p = await db.maybe(
    `SELECT p.*, t.name AS tenant_name, COUNT(DISTINCT f.id)::int AS funding_count
       FROM partners p
       LEFT JOIN tenants t ON t.id = p.tenant_id
       LEFT JOIN funding_requests f ON f.partner_id = p.id
      WHERE p.id = $1 AND p.tenant_id = $2
      GROUP BY p.id, t.name`,
    [ctx.param('id'), tenantId],
  );
  if (!p) throw notFound('Partner not found.');
  const users = await db.many(
    'SELECT id, name, email, role, active, last_login_at, created_at FROM users WHERE partner_id = $1 ORDER BY name',
    [ctx.param('id')],
  );
  return { ...p, users };
});

const PartnerBody = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  contact: z.string().trim().min(1, 'Contact is required.').max(80),
  email: z.string().trim().email('Enter a valid email.'),
  focus: z.string().trim().min(1).max(80),
  segment: z.enum(['Strategic', 'Growth']),
  owner: z.string().trim().max(80).optional().default(''),
  status: z.enum(['Active', 'Invited', 'Suspended', 'Archived']),
  annualBudget: z.number().min(0).max(10_000_000).nullable().optional(),
});

adminRoutes.post('/partners', ...admin, async (ctx) => {
  const b = PartnerBody.parse(await ctx.json());
  const contactEmail = b.email.toLowerCase();
  if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [contactEmail])) {
    throw conflict('A user with this contact email already exists.');
  }
  const tenantId = await adminTenantId(ctx.me);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 10);

  const { p, userId } = await db.tx(async (tx) => {
    const next = (await tx.one(`SELECT COALESCE(MAX(CAST(SPLIT_PART(code, '-', 2) AS INTEGER)), 0) + 1 AS n FROM partners WHERE tenant_id = $1`, [tenantId])).n;
    const partner = await tx.one(
      `INSERT INTO partners (tenant_id, code, name, contact, email, focus, segment, owner, status, annual_budget, goal)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        tenantId,
        `BP-${String(next).padStart(3, '0')}`,
        b.name,
        b.contact,
        contactEmail,
        b.focus,
        b.segment,
        b.owner || ctx.me.name,
        b.status,
        b.annualBudget ?? settings(tenantId).defaultAnnualBudget,
        'Run one joint campaign and complete team enablement this quarter.',
      ],
    );
    const createdUser = await tx.one(
      `INSERT INTO users (name, email, role, partner_id, tenant_id, password_hash)
       VALUES ($1, $2, 'PARTNER', $3, $4, $5) RETURNING id`,
      [b.contact, contactEmail, partner.id, tenantId, passwordHash],
    );
    return { p: partner, userId: createdUser.id as number };
  });

  await audit({ userId: ctx.me.id, tenantId, entity: 'partner', entityId: p.id, action: 'Partner created', note: p.name });
  await audit({ userId: ctx.me.id, tenantId, entity: 'user', entityId: userId, action: 'User created (PARTNER)', note: contactEmail });
  const tenantRow = await db.maybe<{ name: string }>('SELECT name FROM tenants WHERE id = $1', [tenantId]);
  await sendPartnerWelcomeEmail({
    to: contactEmail,
    contactName: b.contact,
    partnerName: p.name,
    partnerCode: p.code,
    workspaceName: tenantRow?.name ?? null,
    segment: p.segment,
    annualBudget: p.annualBudget,
    temporaryPassword,
  });
  ctx.status = 201;
  return p;
});

adminRoutes.put('/partners/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe('SELECT tenant_id FROM partners WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!existing) throw notFound('Partner not found.');
  const b = PartnerBody.parse(await ctx.json());
  await db.run(
    `UPDATE partners SET name=$1, contact=$2, email=$3, focus=$4, segment=$5, owner=$6, status=$7, annual_budget=COALESCE($8, annual_budget)
      WHERE id=$9`,
    [b.name, b.contact, b.email, b.focus, b.segment, b.owner || ctx.me.name, b.status, b.annualBudget ?? null, id],
  );
  await audit({ userId: ctx.me.id, tenantId: existing.tenantId, entity: 'partner', entityId: id, action: 'Partner updated', note: b.name });
  return { ok: true };
});

adminRoutes.delete('/partners/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const partner = await db.maybe('SELECT name, tenant_id FROM partners WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!partner) throw notFound('Partner not found.');

  const fundingCount = (await db.one('SELECT COUNT(*)::int AS n FROM funding_requests WHERE partner_id = $1', [id])).n as number;
  if (fundingCount > 0) {
    throw badRequest(`Cannot delete organisation with ${fundingCount} historical funding request(s). Set status to Archived instead to preserve audit records.`);
  }

  await db.tx(async (tx) => {
    await tx.run('DELETE FROM points_entries WHERE partner_id = $1', [id]);
    await tx.run('DELETE FROM benefit_requests WHERE partner_id = $1', [id]);
    await tx.run('DELETE FROM kit_customisations WHERE partner_id = $1', [id]);
    await tx.run('DELETE FROM users WHERE partner_id = $1', [id]);
    await tx.run('DELETE FROM partners WHERE id = $1', [id]);
  });

  await audit({ userId: ctx.me.id, tenantId: partner.tenantId, entity: 'partner', entityId: id, action: 'Partner deleted', note: partner.name });
  return { ok: true };
});

adminRoutes.post('/partners/:id/status', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const partner = await db.maybe('SELECT name, status, tenant_id FROM partners WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!partner) throw notFound('Partner not found.');
  const { active } = z.object({ active: z.boolean() }).parse(await ctx.json());
  const nextStatus = active ? 'Active' : 'Suspended';
  await db.run('UPDATE partners SET status = $1 WHERE id = $2', [nextStatus, id]);
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'partner',
    entityId: id,
    action: active ? 'Partner activated' : 'Partner paused',
    fromStatus: partner.status,
    toStatus: nextStatus,
    note: partner.name,
  });
  return { ok: true, status: nextStatus };
});

// ---------- Settings (global or per partner organisation) ----------

const SettingsBody = z.object({
  partnerId: z.number().int().min(0).default(0),
  programmeName: z.string().trim().min(1, 'Programme name is required.').max(80),
  contributionPercent: z.number().min(1, 'Contribution must be at least 1%.').max(100, 'Contribution cannot exceed 100%.'),
  maxRequestGbp: z.number().min(1).max(10_000_000),
  defaultAnnualBudget: z.number().min(0).max(10_000_000),
  pointsPerActivity: z.number().int().min(0).max(100_000),
  pointsPerApprovedClaim: z.number().int().min(0).max(100_000),
});

adminRoutes.get('/settings', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const partners = await db.many<{ id: number; name: string; code: string; status: string }>(
    'SELECT id, name, code, status FROM partners WHERE tenant_id = $1 ORDER BY name',
    [tenantId],
  );
  const requestedId = Number(ctx.query.get('partnerId')) || 0;
  const partnerId = partners.some((p) => p.id === requestedId) ? requestedId : 0;
  return { partnerId, partners, values: settings(tenantId, partnerId), defaults: DEFAULT_SETTINGS };
});

adminRoutes.put('/settings', ...admin, async (ctx) => {
  const b = SettingsBody.parse(await ctx.json());
  const tenantId = await adminTenantId(ctx.me);
  if (b.partnerId > 0 && !(await db.maybe('SELECT id FROM partners WHERE id = $1 AND tenant_id = $2', [b.partnerId, tenantId]))) {
    throw badRequest('Unknown partner organisation.');
  }
  const { partnerId, ...rules } = b;
  const saved = await saveSettings(rules, tenantId, partnerId);
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'settings',
    entityId: partnerId,
    action: partnerId ? 'Organisation settings updated' : 'Settings updated',
  });
  return { partnerId, values: saved, defaults: DEFAULT_SETTINGS };
});

// ---------- Campaign library (kits) ----------

const KitAsset = z.object({
  name: z.string().trim().min(1).max(120),
  detail: z.string().trim().min(1).max(200),
  customisable: z.boolean().default(false),
  fileId: z.string().max(120).optional(),
  fileName: z.string().max(200).optional(),
  fileMime: z.string().max(120).optional(),
  fileSize: z.number().int().nonnegative().optional(),
});

const KitBody = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(100),
  type: z.string().trim().min(1, 'Solution / type is required.').max(60),
  description: z.string().trim().min(1, 'Description is required.').max(500),
  audience: z.string().trim().min(1).max(120).default('Business & IT leaders'),
  channel: z.string().trim().min(1).max(120).default('Webinar + email'),
  prepTime: z.string().trim().min(1).max(60).default('2–3 weeks'),
  market: z.string().trim().min(1).max(80).default('UK / English'),
  version: z.string().trim().min(1).max(20).default('1.0'),
  expiry: z.string().trim().min(1).max(60).default('31 December 2026'),
  assets: z.array(KitAsset).min(1, 'Include at least one kit asset.'),
});

async function uniqueKitSlug(title: string, tenantId: number) {
  const base = slugify(title);
  let candidate = base;
  let n = 2;
  while (await db.maybe('SELECT id FROM campaign_kits WHERE tenant_id = $1 AND slug = $2', [tenantId, candidate])) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

adminRoutes.get('/kits', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  return db.many(
    `SELECT k.*,
            (SELECT COUNT(*) FROM funding_requests f WHERE f.kit_id = k.id)::int AS funding_count,
            (SELECT COUNT(*) FROM kit_customisations kc WHERE kc.kit_id = k.id)::int AS customisation_count,
            (SELECT COUNT(*) FROM audit_log a WHERE a.entity = 'kit' AND a.entity_id = k.id AND a.action = 'Exported')::int AS export_count
       FROM campaign_kits k WHERE k.tenant_id = $1 ORDER BY k.code, k.id`,
    [tenantId],
  );
});

adminRoutes.get('/kits/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const k = await db.maybe(
    `SELECT k.*,
            (SELECT COUNT(*) FROM funding_requests f WHERE f.kit_id = k.id)::int AS funding_count,
            (SELECT COUNT(*) FROM audit_log a WHERE a.entity = 'kit' AND a.entity_id = k.id AND a.action = 'Exported')::int AS export_count
       FROM campaign_kits k WHERE k.id = $1 AND k.tenant_id = $2`,
    [ctx.param('id'), tenantId],
  );
  if (!k) throw notFound('Campaign kit not found.');
  return k;
});

adminRoutes.post('/kits', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const b = KitBody.parse(await ctx.json());
  const slug = await uniqueKitSlug(b.title, tenantId);
  const next = (await db.one(`SELECT COALESCE(MAX(CAST(NULLIF(regexp_replace(code, '[^0-9]', '', 'g'), '') AS INTEGER)), 0) + 1 AS n FROM campaign_kits WHERE tenant_id = $1`, [tenantId])).n;
  const code = String(next).padStart(2, '0');
  const kit = await db.one(
    `INSERT INTO campaign_kits (tenant_id, slug, code, title, type, description, audience, channel, prep_time, market, version, expiry, assets)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING *`,
    [tenantId, slug, code, b.title, b.type, b.description, b.audience, b.channel, b.prepTime, b.market, b.version, b.expiry, JSON.stringify(b.assets)],
  );
  await audit({ userId: ctx.me.id, tenantId, entity: 'kit', entityId: kit.id, action: 'Kit created', note: b.title });
  ctx.status = 201;
  return kit;
});

adminRoutes.put('/kits/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe<{ id: number; assets: z.infer<typeof KitAsset>[] }>('SELECT id, assets FROM campaign_kits WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!existing) throw notFound('Campaign kit not found.');
  const b = KitBody.parse(await ctx.json());
  const mergedAssets = b.assets.map((a, i) => {
    const prev = existing.assets?.find((p) => p.name.toLowerCase() === a.name.toLowerCase()) ?? existing.assets?.[i];
    if (!a.fileId && prev?.fileId) {
      return { ...a, fileId: prev.fileId, fileName: prev.fileName, fileMime: prev.fileMime, fileSize: prev.fileSize };
    }
    return a;
  });
  await db.run(
    `UPDATE campaign_kits
        SET title=$1, type=$2, description=$3, audience=$4, channel=$5, prep_time=$6, market=$7, version=$8, expiry=$9, assets=$10::jsonb
      WHERE id=$11 AND tenant_id=$12`,
    [b.title, b.type, b.description, b.audience, b.channel, b.prepTime, b.market, b.version, b.expiry, JSON.stringify(mergedAssets), id, tenantId],
  );
  await audit({ userId: ctx.me.id, tenantId, entity: 'kit', entityId: id, action: 'Kit updated', note: b.title });
  return { ok: true };
});

adminRoutes.post('/kits/:id/assets/:index/file', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const index = Number(ctx.params.index);
  const kit = await db.maybe<{ id: number; title: string; assets: z.infer<typeof KitAsset>[] }>('SELECT id, title, assets FROM campaign_kits WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!kit) throw notFound('Campaign kit not found.');
  if (!Number.isInteger(index) || index < 0 || index >= kit.assets.length) throw notFound('Kit asset not found.');
  const saved = await saveOptionalSingleUpload(await ctx.form(), 'file', `kits/${id}`);
  if (!saved) throw badRequest('Choose a file to upload.');

  const prev = kit.assets[index];
  if (prev.fileId) removeStored(prev.fileId);
  const nextAssets = kit.assets.map((a, i) =>
    i === index ? { ...a, fileId: saved.storedAs, fileName: saved.name, fileMime: saved.mime, fileSize: saved.size } : a,
  );
  await db.run('UPDATE campaign_kits SET assets = $1::jsonb WHERE id = $2', [JSON.stringify(nextAssets), id]);
  await audit({ userId: ctx.me.id, tenantId, entity: 'kit', entityId: id, action: 'Kit asset file uploaded', note: `${prev.name} · ${saved.name}` });
  return { ok: true, fileName: saved.name };
});

adminRoutes.delete('/kits/:id/assets/:index/file', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const index = Number(ctx.params.index);
  const kit = await db.maybe<{ id: number; title: string; assets: z.infer<typeof KitAsset>[] }>('SELECT id, title, assets FROM campaign_kits WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!kit) throw notFound('Campaign kit not found.');
  if (!Number.isInteger(index) || index < 0 || index >= kit.assets.length) throw notFound('Kit asset not found.');

  const prev = kit.assets[index];
  if (prev.fileId) removeStored(prev.fileId);
  const nextAssets = kit.assets.map((a, i) => {
    if (i !== index) return a;
    const { fileId: _id, fileName: _fn, fileMime: _fm, fileSize: _fs, ...rest } = a;
    return rest;
  });
  await db.run('UPDATE campaign_kits SET assets = $1::jsonb WHERE id = $2', [JSON.stringify(nextAssets), id]);
  await audit({ userId: ctx.me.id, tenantId, entity: 'kit', entityId: id, action: 'Kit asset file removed', note: prev.name });
  return { ok: true };
});

adminRoutes.post('/kits/:id/archive', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const kit = await db.maybe('SELECT title FROM campaign_kits WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!kit) throw notFound('Campaign kit not found.');
  const { archived } = z.object({ archived: z.boolean() }).parse(await ctx.json());
  await db.run('UPDATE campaign_kits SET archived = $1 WHERE id = $2', [archived, id]);
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'kit',
    entityId: id,
    action: archived ? 'Kit archived' : 'Kit restored',
    note: kit.title,
  });
  return { ok: true, archived };
});

adminRoutes.delete('/kits/:id', ...admin, async (ctx) => {
  const tenantId = await adminTenantId(ctx.me);
  const id = ctx.param('id');
  const kit = await db.maybe('SELECT title FROM campaign_kits WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!kit) throw notFound('Campaign kit not found.');
  const used = (await db.one('SELECT COUNT(*)::int AS n FROM funding_requests WHERE kit_id = $1', [id])).n as number;
  if (used > 0) {
    throw badRequest(`Cannot delete kit used by ${used} funding request(s).`);
  }
  await db.tx(async (tx) => {
    await tx.run('DELETE FROM kit_customisations WHERE kit_id = $1', [id]);
    await tx.run('DELETE FROM campaign_kits WHERE id = $1', [id]);
  });
  await audit({ userId: ctx.me.id, tenantId, entity: 'kit', entityId: id, action: 'Kit deleted', note: kit.title });
  return { ok: true };
});
