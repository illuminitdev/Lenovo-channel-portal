import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db';
import { auth, forgetUser, role } from '../auth';
import { badRequest, conflict, notFound } from '../lib/http';
import { Router } from '../lib/router';
import { audit } from '../services/audit';

/** Platform administration: tenants, tenant admins, and tenant admin access requests. */
export const platformRoutes = new Router();
const platform = [auth, role('PLATFORM_ADMIN')] as const;

const password = z.string().min(8, 'Password must be at least 8 characters.').max(200);

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'tenant'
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

// ---------- Overview ----------

platformRoutes.get('/overview', ...platform, async () => {
  const [tenants, admins, requests, partners, users] = await Promise.all([
    db.one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'Active')::int AS active FROM tenants`),
    db.one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE active)::int AS active FROM users WHERE role = 'ADMIN'`),
    db.one(
      `SELECT COUNT(*) FILTER (WHERE status = 'Pending')::int AS pending,
              COUNT(*) FILTER (WHERE status = 'Approved')::int AS approved,
              COUNT(*) FILTER (WHERE status = 'Rejected')::int AS rejected
         FROM tenant_access_requests`,
    ),
    db.one(`SELECT COUNT(*)::int AS total FROM partners`),
    db.one(`SELECT COUNT(*)::int AS total FROM users WHERE role <> 'PLATFORM_ADMIN'`),
  ]);

  return {
    tenants: { total: tenants.total, active: tenants.active, suspended: tenants.total - tenants.active },
    admins: { total: admins.total, active: admins.active, inactive: admins.total - admins.active },
    requests: { pending: requests.pending, approved: requests.approved, rejected: requests.rejected },
    partners: partners.total,
    users: users.total,
  };
});

// ---------- Access requests ----------

platformRoutes.get('/requests/count', ...platform, async () => {
  const row = await db.one(`SELECT COUNT(*)::int AS count FROM tenant_access_requests WHERE status = 'Pending'`);
  return { count: row.count as number };
});

platformRoutes.get('/requests', ...platform, () =>
  db.many(
    `SELECT r.id, r.name, r.email, r.company_name, r.status, r.decision_note, r.decided_at, r.tenant_id, r.created_at,
            u.name AS decided_by_name, t.name AS tenant_name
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

platformRoutes.post('/requests/:id/decision', ...platform, async (ctx) => {
  const id = ctx.param('id');
  const req = await db.maybe('SELECT * FROM tenant_access_requests WHERE id = $1', [id]);
  if (!req) throw notFound('Access request not found.');
  if (req.status !== 'Pending') throw conflict('Only pending requests can be decided.');

  const { decision, note } = RequestDecision.parse(await ctx.json());
  if (decision === 'Rejected' && !note) throw badRequest('Provide a reason for rejecting this request.');

  if (decision === 'Approved') {
    const existingUser = await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [req.email]);
    if (existingUser) throw conflict('A user with this email already exists.');

    const existingTenant = await db.maybe('SELECT id, name FROM tenants WHERE lower(name) = lower($1)', [req.companyName]);
    if (existingTenant && (await db.maybe(`SELECT id FROM users WHERE tenant_id = $1 AND role = 'ADMIN'`, [existingTenant.id]))) {
      throw conflict('This company workspace already has a tenant administrator.');
    }
    const slug = existingTenant ? null : await uniqueSlug(req.companyName);

    const result = await db.tx(async (tx) => {
      let tenantId: number;
      if (existingTenant) {
        tenantId = existingTenant.id as number;
      } else {
        const createdTenant = await tx.one(
          `INSERT INTO tenants (name, slug, status) VALUES ($1, $2, 'Active') RETURNING id`,
          [req.companyName, slug],
        );
        tenantId = createdTenant.id as number;
      }

      const createdUser = await tx.one(
        `INSERT INTO users (email, password_hash, name, role, tenant_id, active)
         VALUES ($1, $2, $3, 'ADMIN', $4, true) RETURNING id`,
        [req.email.toLowerCase(), req.passwordHash, req.name, tenantId],
      );

      await tx.run(
        `UPDATE tenant_access_requests
            SET status = 'Approved', decision_note = $1, decided_by = $2, decided_at = now(), tenant_id = $3
          WHERE id = $4`,
        [note || null, ctx.me.id, tenantId, req.id],
      );

      return { tenantId, userId: createdUser.id as number };
    });

    await audit({
      userId: ctx.me.id,
      tenantId: result.tenantId,
      entity: 'access_request',
      entityId: req.id,
      action: 'Access request approved',
      fromStatus: 'Pending',
      toStatus: 'Approved',
      note: `${req.companyName} · ${req.email}`,
    });
    return { ok: true, tenantId: result.tenantId, userId: result.userId };
  }

  await db.run(
    `UPDATE tenant_access_requests
        SET status = 'Rejected', decision_note = $1, decided_by = $2, decided_at = now()
      WHERE id = $3`,
    [note, ctx.me.id, req.id],
  );
  await audit({
    userId: ctx.me.id,
    tenantId: null,
    entity: 'access_request',
    entityId: req.id,
    action: 'Access request rejected',
    fromStatus: 'Pending',
    toStatus: 'Rejected',
    note: `${req.companyName} · ${req.email} — ${note}`,
  });
  return { ok: true };
});

// ---------- Tenants ----------

platformRoutes.get('/tenants', ...platform, async () => {
  const [tenants, admins] = await Promise.all([
    db.many(
      `SELECT t.*,
              (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.role = 'ADMIN')::int AS admin_count,
              (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id)::int AS user_count,
              (SELECT COUNT(*) FROM partners p WHERE p.tenant_id = t.id)::int AS partner_count
         FROM tenants t ORDER BY t.name`,
    ),
    db.many(
      `SELECT id, name, email, active, tenant_id, last_login_at, created_at
         FROM users WHERE role = 'ADMIN' AND tenant_id IS NOT NULL ORDER BY name`,
    ),
  ]);
  return tenants.map((t) => ({
    ...t,
    admins: admins.filter((a) => a.tenantId === t.id),
  }));
});

platformRoutes.get('/tenants/:id', ...platform, async (ctx) => {
  const id = ctx.param('id');
  const tenant = await db.maybe('SELECT * FROM tenants WHERE id = $1', [id]);
  if (!tenant) throw notFound('Tenant not found.');
  const [admins, users, counts] = await Promise.all([
    db.many(
      `SELECT id, name, email, active, last_login_at, created_at
         FROM users WHERE tenant_id = $1 AND role = 'ADMIN' ORDER BY name`,
      [id],
    ),
    db.many(
      `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at,
              p.name AS partner_name, p.code AS partner_code
         FROM users u LEFT JOIN partners p ON p.id = u.partner_id
        WHERE u.tenant_id = $1 AND u.role <> 'ADMIN'
        ORDER BY u.role, u.name`,
      [id],
    ),
    db.one(
      `SELECT (SELECT COUNT(*) FROM partners WHERE tenant_id = $1)::int AS partner_count,
              (SELECT COUNT(*) FROM users WHERE tenant_id = $1)::int AS user_count,
              (SELECT COUNT(*) FROM funding_requests f JOIN partners p ON p.id = f.partner_id WHERE p.tenant_id = $1)::int AS funding_count`,
      [id],
    ),
  ]);
  return { ...tenant, ...counts, admins, users };
});

const TenantBody = z.object({
  name: z.string().trim().min(1, 'Company name is required.').max(80),
  status: z.enum(['Active', 'Suspended']).default('Active'),
});

platformRoutes.post('/tenants', ...platform, async (ctx) => {
  const b = TenantBody.parse(await ctx.json());
  if (await db.maybe('SELECT id FROM tenants WHERE lower(name) = lower($1)', [b.name])) {
    throw conflict('A tenant with this name already exists.');
  }
  const slug = await uniqueSlug(b.name);
  const tenant = await db.one('INSERT INTO tenants (name, slug, status) VALUES ($1, $2, $3) RETURNING *', [b.name, slug, b.status]);
  await audit({ userId: ctx.me.id, tenantId: tenant.id, entity: 'tenant', entityId: tenant.id, action: 'Tenant created', note: b.name });
  ctx.status = 201;
  return tenant;
});

platformRoutes.put('/tenants/:id', ...platform, async (ctx) => {
  const id = ctx.param('id');
  const existing = await db.maybe('SELECT id, name, status FROM tenants WHERE id = $1', [id]);
  if (!existing) throw notFound('Tenant not found.');
  const b = TenantBody.parse(await ctx.json());
  const clash = await db.maybe('SELECT id FROM tenants WHERE lower(name) = lower($1) AND id <> $2', [b.name, id]);
  if (clash) throw conflict('A tenant with this name already exists.');

  await db.run('UPDATE tenants SET name = $1, status = $2 WHERE id = $3', [b.name, b.status, id]);
  const tenantUsers = await db.many<{ id: number }>('SELECT id FROM users WHERE tenant_id = $1', [id]);
  for (const u of tenantUsers) forgetUser(u.id);

  await audit({
    userId: ctx.me.id,
    tenantId: id,
    entity: 'tenant',
    entityId: id,
    action: existing.status !== b.status ? `Tenant ${b.status.toLowerCase()}` : 'Tenant updated',
    note: b.name,
  });
  return { ok: true };
});

// ---------- Tenant Admins ----------

const ADMIN_SELECT = `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at,
                             t.id AS tenant_id, t.name AS tenant_name, t.slug AS tenant_slug, t.status AS tenant_status
                        FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id`;

const adminOut = (u: Record<string, any>) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active,
  tenant: u.tenantId ? { id: u.tenantId, name: u.tenantName, slug: u.tenantSlug, status: u.tenantStatus } : null,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

platformRoutes.get('/admins', ...platform, async () =>
  (await db.many(`${ADMIN_SELECT} WHERE u.role = 'ADMIN' ORDER BY t.name, u.name`)).map(adminOut),
);

platformRoutes.get('/admins/:id', ...platform, async (ctx) => {
  const u = await db.maybe(`${ADMIN_SELECT} WHERE u.id = $1 AND u.role = 'ADMIN'`, [ctx.param('id')]);
  if (!u) throw notFound('Tenant admin not found.');
  return adminOut(u);
});

const NewTenantAdmin = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  tenantId: z.number().int().positive('Choose a tenant.'),
  password,
});

platformRoutes.post('/admins', ...platform, async (ctx) => {
  const b = NewTenantAdmin.parse(await ctx.json());
  if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email])) {
    throw conflict('A user with this email already exists.');
  }
  const tenant = await db.maybe('SELECT id, name FROM tenants WHERE id = $1', [b.tenantId]);
  if (!tenant) throw badRequest('Unknown tenant.');
  if (await db.maybe(`SELECT id FROM users WHERE tenant_id = $1 AND role = 'ADMIN'`, [b.tenantId])) {
    throw conflict('This company workspace already has a tenant administrator.');
  }

  const user = await db.one(
    `INSERT INTO users (name, email, role, tenant_id, password_hash) VALUES ($1, $2, 'ADMIN', $3, $4) RETURNING id`,
    [b.name, b.email, b.tenantId, await bcrypt.hash(b.password, 10)],
  );
  await audit({
    userId: ctx.me.id,
    tenantId: b.tenantId,
    entity: 'user',
    entityId: user.id,
    action: 'Tenant admin created',
    note: `${tenant.name} · ${b.email}`,
  });
  ctx.status = 201;
  return { id: user.id };
});

const EditTenantAdmin = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  tenantId: z.number().int().positive('Choose a tenant.'),
  active: z.boolean(),
});

platformRoutes.put('/admins/:id', ...platform, async (ctx) => {
  const id = ctx.param('id');
  const existing = await db.maybe(`SELECT id, active FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!existing) throw notFound('Tenant admin not found.');
  const b = EditTenantAdmin.parse(await ctx.json());
  const clash = await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1) AND id <> $2', [b.email, id]);
  if (clash) throw conflict('A user with this email already exists.');
  const tenant = await db.maybe('SELECT id FROM tenants WHERE id = $1', [b.tenantId]);
  if (!tenant) throw badRequest('Unknown tenant.');
  if (await db.maybe(`SELECT id FROM users WHERE tenant_id = $1 AND role = 'ADMIN' AND id <> $2`, [b.tenantId, id])) {
    throw conflict('This company workspace already has a tenant administrator.');
  }

  await db.run('UPDATE users SET name = $1, email = $2, tenant_id = $3, active = $4 WHERE id = $5', [
    b.name,
    b.email,
    b.tenantId,
    b.active,
    id,
  ]);
  forgetUser(id);
  await audit({
    userId: ctx.me.id,
    tenantId: b.tenantId,
    entity: 'user',
    entityId: id,
    action: existing.active !== b.active ? (b.active ? 'Tenant admin reactivated' : 'Tenant admin deactivated') : 'Tenant admin updated',
    note: b.email,
  });
  return { ok: true };
});

platformRoutes.post('/admins/:id/password', ...platform, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe(`SELECT email, tenant_id FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!user) throw notFound('Tenant admin not found.');
  const b = z.object({ password }).parse(await ctx.json());
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(b.password, 10), id]);
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'Password reset', note: user.email });
  return { ok: true };
});

platformRoutes.delete('/admins/:id', ...platform, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe(`SELECT email, tenant_id FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!user) throw notFound('Tenant admin not found.');
  await db.run('DELETE FROM users WHERE id = $1', [id]);
  forgetUser(id);
  await audit({ userId: ctx.me.id, tenantId: user.tenantId, entity: 'user', entityId: id, action: 'Tenant admin deleted', note: user.email });
  return { ok: true };
});
