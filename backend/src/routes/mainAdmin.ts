import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db';
import { auth, forgetUser, role } from '../auth';
import { conflict, notFound, badRequest } from '../lib/http';
import { Router } from '../lib/router';
import { audit } from '../services/audit';
import { sendLoginInviteEmail } from '../services/email';

/** Super Admin endpoints: manage Lenovo Customer Admin accounts and view/clear portal records. */
export const mainAdminRoutes = new Router();
const superAdmin = [auth, role('SUPER_ADMIN')] as const;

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

async function defaultTenantId() {
  return (await db.one<{ id: number }>('SELECT id FROM tenants ORDER BY id LIMIT 1')).id;
}

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'workspace'
  );
}

async function resolveCompanyTenant(companyName: string): Promise<number> {
  const existing = await db.maybe('SELECT id FROM tenants WHERE lower(name) = lower($1)', [companyName]);
  if (existing) return existing.id as number;
  const base = slugify(companyName);
  let slug = base;
  let n = 2;
  while (await db.maybe('SELECT id FROM tenants WHERE slug = $1', [slug])) {
    slug = `${base}-${n++}`;
  }
  const created = await db.one(`INSERT INTO tenants (name, slug, status) VALUES ($1, $2, 'Active') RETURNING id`, [companyName, slug]);
  return created.id as number;
}

const ADMIN_SELECT = `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at, u.tenant_id, t.name AS tenant_name
                        FROM users u
                        LEFT JOIN tenants t ON t.id = u.tenant_id`;

const adminOut = (u: Record<string, any>) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active,
  partner: null,
  assignedPartners: [] as { id: number; name: string; code: string }[],
  tenant: u.tenantId ? { id: u.tenantId, name: u.tenantName } : null,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

mainAdminRoutes.get('/profile', ...superAdmin, async (ctx) => {
  const u = await db.maybe(`${ADMIN_SELECT} WHERE u.id = $1`, [ctx.me.id]);
  if (!u) throw notFound('User not found.');
  return adminOut(u);
});

mainAdminRoutes.get('/admins', ...superAdmin, async () =>
  (await db.many(`${ADMIN_SELECT} WHERE u.role = 'ADMIN' ORDER BY u.name`)).map(adminOut),
);

mainAdminRoutes.get('/admins/:id', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const u = await db.maybe(`${ADMIN_SELECT} WHERE u.id = $1 AND u.role = 'ADMIN'`, [id]);
  if (!u) throw notFound('Admin not found.');

  const targetTenantId = (u.tenantId as number | null) ?? (await defaultTenantId());
  const [users, partners] = await Promise.all([
    db.many(
      `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at,
              p.id AS partner_id, p.name AS partner_name, p.code AS partner_code,
              COALESCE((SELECT json_agg(json_build_object('id', rp_p.id, 'name', rp_p.name, 'code', rp_p.code) ORDER BY rp_p.name)
                          FROM reviewer_partners rp
                          JOIN partners rp_p ON rp_p.id = rp.partner_id
                         WHERE rp.reviewer_id = u.id), '[]'::json) AS assigned_partners
         FROM users u
         LEFT JOIN partners p ON p.id = u.partner_id
        WHERE u.tenant_id = $1 AND u.role IN ('PARTNER', 'REVIEWER')
        ORDER BY u.role, u.name`,
      [targetTenantId],
    ),
    db.many(
      `SELECT p.id, p.code, p.name, p.focus, p.segment, p.status,
              (SELECT COUNT(*) FROM users u WHERE u.partner_id = p.id)::int AS user_count
         FROM partners p
        WHERE p.tenant_id = $1
        ORDER BY p.name`,
      [targetTenantId],
    ),
  ]);

  return {
    admin: adminOut(u),
    users: users.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      active: r.active,
      partner: r.partnerId ? { id: r.partnerId, name: r.partnerName, code: r.partnerCode } : null,
      assignedPartners: (r.assignedPartners ?? []) as { id: number; name: string; code: string }[],
      tenant: null,
      lastLoginAt: r.lastLoginAt,
      createdAt: r.createdAt,
    })),
    partners,
  };
});

const NewAdmin = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  companyName: z.string().trim().min(1, 'Company name is required.').max(80),
  password: optionalPassword,
});

mainAdminRoutes.post('/admins', ...superAdmin, async (ctx) => {
  const b = NewAdmin.parse(await ctx.json());
  if (await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email])) {
    throw conflict('A user with this email already exists.');
  }
  const tenantId = await resolveCompanyTenant(b.companyName);
  const temporaryPassword = b.password ?? generateTemporaryPassword();
  const user = await db.one(
    `INSERT INTO users (name, email, role, partner_id, tenant_id, password_hash)
     VALUES ($1, $2, 'ADMIN', NULL, $3, $4) RETURNING id`,
    [b.name, b.email, tenantId, await bcrypt.hash(temporaryPassword, 10)],
  );
  await audit({ userId: ctx.me.id, tenantId, entity: 'user', entityId: user.id, action: 'User created (ADMIN)', note: `${b.companyName} · ${b.email}` });
  const emailResult = await sendLoginInviteEmail({
    to: b.email,
    name: b.name,
    role: 'ADMIN',
    partnerName: b.companyName,
    temporaryPassword,
  });
  ctx.status = 201;
  return { id: user.id, emailSent: emailResult.sent };
});

const EditAdmin = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  companyName: z.string().trim().min(1, 'Company name is required.').max(80),
  active: z.boolean(),
});

mainAdminRoutes.put('/admins/:id', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const existing = await db.maybe(`SELECT id, active FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!existing) throw notFound('Admin not found.');
  const b = EditAdmin.parse(await ctx.json());
  const clash = await db.maybe('SELECT id FROM users WHERE lower(email) = lower($1)', [b.email]);
  if (clash && clash.id !== id) throw conflict('A user with this email already exists.');
  const tenantId = await resolveCompanyTenant(b.companyName);
  await db.run('UPDATE users SET name = $1, email = $2, active = $3, tenant_id = $4 WHERE id = $5', [b.name, b.email, b.active, tenantId, id]);
  forgetUser(id);
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'user',
    entityId: id,
    action: existing.active !== b.active ? (b.active ? 'User reactivated' : 'User paused') : 'User updated',
    note: `${b.companyName} · ${b.email}`,
  });
  return { ok: true };
});

mainAdminRoutes.post('/admins/:id/password', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe(`SELECT email FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!user) throw notFound('Admin not found.');
  const b = z.object({ password }).parse(await ctx.json());
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(b.password, 10), id]);
  await audit({ userId: ctx.me.id, tenantId: null, entity: 'user', entityId: id, action: 'Password reset', note: user.email });
  return { ok: true };
});

mainAdminRoutes.post('/admins/:id/invite', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe(`SELECT id, name, email, role, active FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!user) throw notFound('Admin not found.');
  if (!user.active) throw badRequest('Activate this admin before sending a login invite.');
  const temporaryPassword = generateTemporaryPassword();
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(temporaryPassword, 10), id]);
  const result = await sendLoginInviteEmail({
    to: user.email,
    name: user.name,
    role: 'ADMIN',
    partnerName: null,
    temporaryPassword,
  });
  if (!result.sent) throw badRequest(result.error || 'Could not send invite email.');
  await audit({ userId: ctx.me.id, tenantId: null, entity: 'user', entityId: id, action: 'Invite email sent', note: user.email });
  return { ok: true };
});

mainAdminRoutes.post('/admins/:id/status', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe(`SELECT email FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!user) throw notFound('Admin not found.');
  const { active } = z.object({ active: z.boolean() }).parse(await ctx.json());
  await db.run('UPDATE users SET active = $1 WHERE id = $2', [active, id]);
  forgetUser(id);
  await audit({
    userId: ctx.me.id,
    tenantId: null,
    entity: 'user',
    entityId: id,
    action: active ? 'User reactivated' : 'User paused',
    note: user.email,
  });
  return { ok: true };
});

mainAdminRoutes.delete('/admins/:id', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const user = await db.maybe(`SELECT email FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!user) throw notFound('Admin not found.');
  await db.run('DELETE FROM users WHERE id = $1', [id]);
  forgetUser(id);
  await audit({ userId: ctx.me.id, tenantId: null, entity: 'user', entityId: id, action: 'User deleted', note: user.email });
  return { ok: true };
});

mainAdminRoutes.post('/admins/:id/clear-records', ...superAdmin, async (ctx) => {
  const id = ctx.param('id');
  const adminUser = await db.maybe(`SELECT id, email, tenant_id FROM users WHERE id = $1 AND role = 'ADMIN'`, [id]);
  if (!adminUser) throw notFound('Admin not found.');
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
