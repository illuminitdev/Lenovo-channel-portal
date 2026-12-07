import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db';
import { auth, forgetUser, role } from '../auth';
import { badRequest, conflict, notFound } from '../lib/http';
import { Router } from '../lib/router';
import { audit } from '../services/audit';
import { removeStored, saveOptionalSingleUpload } from '../services/files';
import { round2 } from '../services/rules';
import { DEFAULT_SETTINGS, saveSettings, settings } from '../services/settings';

/** Unified administration: workspaces, access requests, users, partner organisations and per-workspace settings. */
export const adminRoutes = new Router();
const admin = [auth, role('ADMIN')] as const;

const ROLES = ['PARTNER', 'REVIEWER', 'ADMIN'] as const;
const password = z.string().min(8, 'Password must be at least 8 characters.').max(200);

const activeAdmins = async (excludeId: number) =>
  (await db.one(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'ADMIN' AND active AND id <> $1`, [excludeId])).n as number;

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

/** Partner users must belong to an organisation; reviewers belong to the portal; admins have no tenant restriction. */
async function resolveLinks(roleName: string, partnerId: number | null | undefined) {
  if (roleName === 'ADMIN') return { tenantId: null, partnerId: null };
  const tenantId = await defaultTenantId();
  if (roleName === 'REVIEWER') return { tenantId, partnerId: null };
  if (!partnerId) throw badRequest('Choose the partner organisation for this user.');
  if (!(await db.maybe('SELECT id FROM partners WHERE id = $1', [partnerId]))) {
    throw badRequest('Unknown partner organisation.');
  }
  return { tenantId, partnerId };
}

// ---------- Overview ----------

adminRoutes.get('/overview', ...admin, async (ctx) => {
  const page = Math.max(1, Number(ctx.query.get('page')) || 1);
  const limit = 10;
  const offset = (page - 1) * limit;

  const [workspaces, pendingRequests, users, partners, funding, claims, recent, totalRecent] = await Promise.all([
    db.one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'Active')::int AS active FROM tenants`),
    db.one(`SELECT COUNT(*)::int AS n FROM tenant_access_requests WHERE status = 'Pending'`),
    db.one(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE active)::int AS active, COUNT(*) FILTER (WHERE NOT active)::int AS inactive,
              COUNT(*) FILTER (WHERE role = 'PARTNER')::int AS partner, COUNT(*) FILTER (WHERE role = 'REVIEWER')::int AS reviewer,
              COUNT(*) FILTER (WHERE role = 'ADMIN')::int AS admin,
              COUNT(*) FILTER (WHERE last_login_at > now() - interval '7 days')::int AS active_this_week
         FROM users`,
    ),
    db.one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'Active')::int AS active FROM partners`),
    db.one(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'Submitted')::int AS submitted,
              COALESCE(SUM(amount) FILTER (WHERE status = 'Approved'), 0) AS approved_amount
         FROM funding_requests`,
    ),
    db.one(
      `SELECT COUNT(*) FILTER (WHERE status = 'Submitted')::int AS submitted,
              COALESCE(SUM(amount) FILTER (WHERE status = 'Approved'), 0) AS approved_amount,
              COALESCE(SUM(amount) FILTER (WHERE paid_at IS NOT NULL), 0) AS paid_amount
         FROM claims`,
    ),
    db.many(
      `SELECT a.id, a.entity, a.action, a.note, a.created_at,
              t.name AS tenant_name,
              COALESCE(u.name, CASE WHEN a.user_id IS NULL THEN 'System' ELSE 'Deleted user' END) AS by
         FROM audit_log a
         LEFT JOIN users u ON u.id = a.user_id
         LEFT JOIN tenants t ON t.id = a.tenant_id
        ORDER BY a.created_at DESC, a.id DESC LIMIT $1 OFFSET $2`,
      [limit, offset],
    ),
    db.one(`SELECT COUNT(*)::int AS n FROM audit_log`),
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
});

adminRoutes.post('/requests/:id/decision', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const req = await db.maybe('SELECT * FROM tenant_access_requests WHERE id = $1', [id]);
  if (!req) throw notFound('Access request not found.');
  if (req.status !== 'Pending') throw conflict('Only pending requests can be decided.');

  const { decision, note } = RequestDecision.parse(await ctx.json());
  if (decision === 'Rejected' && !note) throw badRequest('Provide a reason for rejecting this request.');

  if (decision === 'Approved') {
    if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [req.email])) {
      throw conflict('A user with this email already exists.');
    }
    const tenantId = req.tenantId as number;
    const tenant = await db.maybe('SELECT id, name FROM tenants WHERE id = $1', [tenantId]);
    if (!tenant) throw badRequest('Target workspace no longer exists.');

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

      await tx.run(
        `INSERT INTO users (email, password_hash, name, role, partner_id, tenant_id, active)
         VALUES ($1, $2, $3, $4, $5, $6, true)`,
        [req.email.toLowerCase(), req.passwordHash, req.name, req.requestedRole, partnerId, tenantId],
      );

      await tx.run(
        `UPDATE tenant_access_requests
            SET status = 'Approved', decision_note = $1, decided_by = $2, decided_at = now()
          WHERE id = $3`,
        [note || null, ctx.me.id, req.id],
      );
    });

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

async function syncReviewerPartners(reviewerId: number, roleName: string, partnerIds: number[]) {
  await db.run('DELETE FROM reviewer_partners WHERE reviewer_id = $1', [reviewerId]);
  if (roleName !== 'REVIEWER' || !partnerIds.length) return;
  const unique = [...new Set(partnerIds)];
  await db.run(
    `INSERT INTO reviewer_partners (reviewer_id, partner_id)
     SELECT $1, id FROM partners WHERE id = ANY($2::int[])
     ON CONFLICT DO NOTHING`,
    [reviewerId, unique],
  );
}

adminRoutes.get('/users', ...admin, async () => (await db.many(`${USER_SELECT} ORDER BY u.role, u.name`)).map(userOut));

adminRoutes.get('/users/:id', ...admin, async (ctx) => {
  const u = await db.maybe(`${USER_SELECT} WHERE u.id = $1`, [ctx.param('id')]);
  if (!u) throw notFound('User not found.');
  return userOut(u);
});

const NewUser = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  role: z.enum(ROLES),
  partnerId: z.number().int().nullable().optional(),
  partnerIds: z.array(z.number().int().positive()).optional().default([]),
  password,
});

adminRoutes.post('/users', ...admin, async (ctx) => {
  const b = NewUser.parse(await ctx.json());
  if (b.role === 'ADMIN') throw badRequest('Admins cannot create other admin accounts.');
  if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email])) {
    throw conflict('A user with this email already exists.');
  }
  const { tenantId, partnerId } = await resolveLinks(b.role, b.partnerId);
  const user = await db.one('INSERT INTO users (name, email, role, partner_id, tenant_id, password_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [
    b.name,
    b.email,
    b.role,
    partnerId,
    tenantId,
    await bcrypt.hash(b.password, 10),
  ]);
  await syncReviewerPartners(user.id, b.role, b.partnerIds);
  await audit({ userId: ctx.me.id, tenantId, entity: 'user', entityId: user.id, action: `User created (${b.role})`, note: b.email });
  ctx.status = 201;
  return { id: user.id };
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
  const id = ctx.param('id');
  const existing = await db.maybe('SELECT id, role, active FROM users WHERE id = $1', [id]);
  if (!existing) throw notFound('User not found.');
  const b = EditUser.parse(await ctx.json());
  if (existing.role !== 'ADMIN' && b.role === 'ADMIN') throw badRequest('Cannot promote users to admin.');
  const clash = await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email]);
  if (clash && clash.id !== id) throw conflict('A user with this email already exists.');
  if (id === ctx.me.id && (!b.active || b.role !== 'ADMIN')) throw badRequest('You cannot deactivate or demote your own account.');
  if (existing.role === 'ADMIN' && (b.role !== 'ADMIN' || !b.active) && (await activeAdmins(id)) === 0) {
    throw badRequest('At least one active admin is required.');
  }
  const { tenantId, partnerId } = await resolveLinks(b.role, b.partnerId);
  await db.run('UPDATE users SET name=$1, email=$2, role=$3, active=$4, partner_id=$5, tenant_id=$6 WHERE id=$7', [
    b.name,
    b.email,
    b.role,
    b.active,
    partnerId,
    tenantId,
    id,
  ]);
  await syncReviewerPartners(id, b.role, b.partnerIds);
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
  const id = ctx.param('id');
  const user = await db.maybe('SELECT email, tenant_id FROM users WHERE id = $1', [id]);
  if (!user) throw notFound('User not found.');
  const b = z.object({ password }).parse(await ctx.json());
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(b.password, 10), id]);
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'Password reset', note: user.email });
  return { ok: true };
});

adminRoutes.delete('/users/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe('SELECT email, role, active, tenant_id FROM users WHERE id = $1', [id]);
  if (!user) throw notFound('User not found.');
  if (id === ctx.me.id) throw badRequest('You cannot delete your own account.');
  if (user.role === 'ADMIN' && user.active && (await activeAdmins(id)) === 0) {
    throw badRequest('At least one active admin is required.');
  }
  await db.run('DELETE FROM users WHERE id = $1', [id]);
  forgetUser(id);
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'User deleted', note: user.email });
  return { ok: true };
});

// ---------- Partner organisations ----------

adminRoutes.get('/partners', ...admin, () =>
  db.many(
    `SELECT p.*, t.name AS tenant_name,
            (SELECT COUNT(*) FROM users u WHERE u.partner_id = p.id)::int AS user_count,
            (SELECT COUNT(*) FROM funding_requests f WHERE f.partner_id = p.id)::int AS funding_count
       FROM partners p LEFT JOIN tenants t ON t.id = p.tenant_id
      ORDER BY t.name, p.code`,
  ),
);

adminRoutes.get('/partners/:id', ...admin, async (ctx) => {
  const p = await db.maybe(
    `SELECT p.*, t.name AS tenant_name, COUNT(DISTINCT f.id)::int AS funding_count
       FROM partners p
       LEFT JOIN tenants t ON t.id = p.tenant_id
       LEFT JOIN funding_requests f ON f.partner_id = p.id
      WHERE p.id = $1
      GROUP BY p.id, t.name`,
    [ctx.param('id')],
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
  owner: z.string().trim().min(1, 'Programme owner is required.').max(80),
  status: z.enum(['Active', 'Invited', 'Suspended', 'Archived']),
  annualBudget: z.number().min(0).max(10_000_000).nullable().optional(),
});

adminRoutes.post('/partners', ...admin, async (ctx) => {
  const b = PartnerBody.parse(await ctx.json());
  const tenantId = await defaultTenantId();
  const next = (await db.one(`SELECT COALESCE(MAX(CAST(SPLIT_PART(code, '-', 2) AS INTEGER)), 0) + 1 AS n FROM partners WHERE tenant_id = $1`, [tenantId])).n;
  const p = await db.one(
    `INSERT INTO partners (tenant_id, code, name, contact, email, focus, segment, owner, status, annual_budget, goal)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [
      tenantId,
      `BP-${String(next).padStart(3, '0')}`,
      b.name,
      b.contact,
      b.email,
      b.focus,
      b.segment,
      b.owner,
      b.status,
      b.annualBudget ?? settings(tenantId).defaultAnnualBudget,
      'Run one joint campaign and complete team enablement this quarter.',
    ],
  );
  await audit({ userId: ctx.me.id, tenantId, entity: 'partner', entityId: p.id, action: 'Partner created', note: p.name });
  ctx.status = 201;
  return p;
});

adminRoutes.put('/partners/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const existing = await db.maybe('SELECT tenant_id FROM partners WHERE id = $1', [id]);
  if (!existing) throw notFound('Partner not found.');
  const b = PartnerBody.parse(await ctx.json());
  await db.run(
    `UPDATE partners SET name=$1, contact=$2, email=$3, focus=$4, segment=$5, owner=$6, status=$7, annual_budget=COALESCE($8, annual_budget)
      WHERE id=$9`,
    [b.name, b.contact, b.email, b.focus, b.segment, b.owner, b.status, b.annualBudget ?? null, id],
  );
  await audit({ userId: ctx.me.id, tenantId: existing.tenantId, entity: 'partner', entityId: id, action: 'Partner updated', note: b.name });
  return { ok: true };
});

adminRoutes.delete('/partners/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const partner = await db.maybe('SELECT name, tenant_id FROM partners WHERE id = $1', [id]);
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
  const tenantId = await defaultTenantId();
  const partners = await db.many<{ id: number; name: string; code: string; status: string }>(
    'SELECT id, name, code, status FROM partners ORDER BY name',
  );
  const requestedId = Number(ctx.query.get('partnerId')) || 0;
  const partnerId = partners.some((p) => p.id === requestedId) ? requestedId : 0;
  return { partnerId, partners, values: settings(tenantId, partnerId), defaults: DEFAULT_SETTINGS };
});

adminRoutes.put('/settings', ...admin, async (ctx) => {
  const b = SettingsBody.parse(await ctx.json());
  const tenantId = await defaultTenantId();
  if (b.partnerId > 0 && !(await db.maybe('SELECT id FROM partners WHERE id = $1', [b.partnerId]))) {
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

async function uniqueKitSlug(title: string) {
  const base = slugify(title);
  let candidate = base;
  let n = 2;
  while (await db.maybe('SELECT id FROM campaign_kits WHERE slug = $1', [candidate])) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

adminRoutes.get('/kits', ...admin, () =>
  db.many(
    `SELECT k.*,
            (SELECT COUNT(*) FROM funding_requests f WHERE f.kit_id = k.id)::int AS funding_count,
            (SELECT COUNT(*) FROM kit_customisations kc WHERE kc.kit_id = k.id)::int AS customisation_count,
            (SELECT COUNT(*) FROM audit_log a WHERE a.entity = 'kit' AND a.entity_id = k.id AND a.action = 'Exported')::int AS export_count
       FROM campaign_kits k ORDER BY k.code, k.id`,
  ),
);

adminRoutes.get('/kits/:id', ...admin, async (ctx) => {
  const k = await db.maybe(
    `SELECT k.*,
            (SELECT COUNT(*) FROM funding_requests f WHERE f.kit_id = k.id)::int AS funding_count,
            (SELECT COUNT(*) FROM audit_log a WHERE a.entity = 'kit' AND a.entity_id = k.id AND a.action = 'Exported')::int AS export_count
       FROM campaign_kits k WHERE k.id = $1`,
    [ctx.param('id')],
  );
  if (!k) throw notFound('Campaign kit not found.');
  return k;
});

adminRoutes.post('/kits', ...admin, async (ctx) => {
  const b = KitBody.parse(await ctx.json());
  const slug = await uniqueKitSlug(b.title);
  const next = (await db.one(`SELECT COALESCE(MAX(CAST(NULLIF(regexp_replace(code, '[^0-9]', '', 'g'), '') AS INTEGER)), 0) + 1 AS n FROM campaign_kits`)).n;
  const code = String(next).padStart(2, '0');
  const kit = await db.one(
    `INSERT INTO campaign_kits (slug, code, title, type, description, audience, channel, prep_time, market, version, expiry, assets)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) RETURNING *`,
    [slug, code, b.title, b.type, b.description, b.audience, b.channel, b.prepTime, b.market, b.version, b.expiry, JSON.stringify(b.assets)],
  );
  await audit({ userId: ctx.me.id, tenantId: await defaultTenantId(), entity: 'kit', entityId: kit.id, action: 'Kit created', note: b.title });
  ctx.status = 201;
  return kit;
});

adminRoutes.put('/kits/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const existing = await db.maybe<{ id: number; assets: z.infer<typeof KitAsset>[] }>('SELECT id, assets FROM campaign_kits WHERE id = $1', [id]);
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
      WHERE id=$11`,
    [b.title, b.type, b.description, b.audience, b.channel, b.prepTime, b.market, b.version, b.expiry, JSON.stringify(mergedAssets), id],
  );
  await audit({ userId: ctx.me.id, tenantId: await defaultTenantId(), entity: 'kit', entityId: id, action: 'Kit updated', note: b.title });
  return { ok: true };
});

adminRoutes.post('/kits/:id/assets/:index/file', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const index = Number(ctx.params.index);
  const kit = await db.maybe<{ id: number; title: string; assets: z.infer<typeof KitAsset>[] }>('SELECT id, title, assets FROM campaign_kits WHERE id = $1', [id]);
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
  await audit({ userId: ctx.me.id, tenantId: await defaultTenantId(), entity: 'kit', entityId: id, action: 'Kit asset file uploaded', note: `${prev.name} · ${saved.name}` });
  return { ok: true, fileName: saved.name };
});

adminRoutes.delete('/kits/:id/assets/:index/file', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const index = Number(ctx.params.index);
  const kit = await db.maybe<{ id: number; title: string; assets: z.infer<typeof KitAsset>[] }>('SELECT id, title, assets FROM campaign_kits WHERE id = $1', [id]);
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
  await audit({ userId: ctx.me.id, tenantId: await defaultTenantId(), entity: 'kit', entityId: id, action: 'Kit asset file removed', note: prev.name });
  return { ok: true };
});

adminRoutes.post('/kits/:id/archive', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const kit = await db.maybe('SELECT title FROM campaign_kits WHERE id = $1', [id]);
  if (!kit) throw notFound('Campaign kit not found.');
  const { archived } = z.object({ archived: z.boolean() }).parse(await ctx.json());
  await db.run('UPDATE campaign_kits SET archived = $1 WHERE id = $2', [archived, id]);
  await audit({
    userId: ctx.me.id,
    tenantId: await defaultTenantId(),
    entity: 'kit',
    entityId: id,
    action: archived ? 'Kit archived' : 'Kit restored',
    note: kit.title,
  });
  return { ok: true, archived };
});

adminRoutes.delete('/kits/:id', ...admin, async (ctx) => {
  const id = ctx.param('id');
  const kit = await db.maybe('SELECT title FROM campaign_kits WHERE id = $1', [id]);
  if (!kit) throw notFound('Campaign kit not found.');
  const used = (await db.one('SELECT COUNT(*)::int AS n FROM funding_requests WHERE kit_id = $1', [id])).n as number;
  if (used > 0) {
    throw badRequest(`Cannot delete kit used by ${used} funding request(s).`);
  }
  await db.tx(async (tx) => {
    await tx.run('DELETE FROM kit_customisations WHERE kit_id = $1', [id]);
    await tx.run('DELETE FROM campaign_kits WHERE id = $1', [id]);
  });
  await audit({ userId: ctx.me.id, tenantId: await defaultTenantId(), entity: 'kit', entityId: id, action: 'Kit deleted', note: kit.title });
  return { ok: true };
});
