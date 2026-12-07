import { db } from '../db';
import { auth, ownTenantId, role } from '../auth';
import { Router } from '../lib/router';
import { partnerBudget } from '../services/budget';
import { loadFunding, publicFunding } from '../services/serialize';

export const reviewRoutes = new Router();

/** Number of items waiting for a decision (for the menu badge): one small query. */
reviewRoutes.get('/count', auth, role('REVIEWER'), async (ctx) => {
  const tenantId = ownTenantId(ctx.me);
  const partnerIds = ctx.me.assignedPartnerIds;
  const r = await db.one(
    `SELECT (SELECT COUNT(*) FROM funding_requests f JOIN partners p ON p.id = f.partner_id WHERE f.status = 'Submitted' AND p.tenant_id = $1 AND p.id = ANY($2::int[]))
          + (SELECT COUNT(*) FROM campaigns c JOIN funding_requests f ON f.id = c.funding_id JOIN partners p ON p.id = f.partner_id WHERE c.asset_status = 'Submitted' AND p.tenant_id = $1 AND p.id = ANY($2::int[]))
          + (SELECT COUNT(*) FROM claims cl JOIN campaigns c ON c.id = cl.campaign_id JOIN funding_requests f ON f.id = c.funding_id JOIN partners p ON p.id = f.partner_id WHERE cl.status = 'Submitted' AND p.tenant_id = $1 AND p.id = ANY($2::int[]))
          + (SELECT COUNT(*) FROM benefit_requests br JOIN partners p ON p.id = br.partner_id WHERE br.status = 'Pending' AND p.tenant_id = $1 AND p.id = ANY($2::int[]))
          + (SELECT COUNT(*) FROM points_entries pe JOIN partners p ON p.id = pe.partner_id WHERE pe.status = 'Pending' AND p.tenant_id = $1 AND p.id = ANY($2::int[])) AS count`,
    [tenantId, partnerIds],
  );
  return { count: Number(r.count) };
});

/** Everything waiting for a programme decision. */
reviewRoutes.get('/queue', auth, role('REVIEWER'), async (ctx) => {
  const tenantId = ownTenantId(ctx.me);
  const partnerIds = ctx.me.assignedPartnerIds;
  const [funding, assets, claims, payments, benefits, points] = await Promise.all([
    loadFunding(`f.status = 'Submitted' AND p.tenant_id = $1 AND p.id = ANY($2::int[])`, [tenantId, partnerIds], 'f.submitted_at'),
    loadFunding(`p.tenant_id = $1 AND p.id = ANY($2::int[]) AND EXISTS (SELECT 1 FROM campaigns c WHERE c.funding_id = f.id AND c.asset_status = 'Submitted')`, [tenantId, partnerIds]),
    loadFunding(
      `p.tenant_id = $1 AND p.id = ANY($2::int[]) AND EXISTS (SELECT 1 FROM campaigns c JOIN claims cl ON cl.campaign_id = c.id WHERE c.funding_id = f.id AND cl.status = 'Submitted')`,
      [tenantId, partnerIds],
    ),
    loadFunding(
      `p.tenant_id = $1 AND p.id = ANY($2::int[]) AND EXISTS (SELECT 1 FROM campaigns c JOIN claims cl ON cl.campaign_id = c.id WHERE c.funding_id = f.id AND cl.status = 'Approved' AND cl.paid_at IS NULL)`,
      [tenantId, partnerIds],
    ),
    db.many(
      `SELECT r.id, p.name AS partner, b.name AS benefit, r.note, r.created_at
         FROM benefit_requests r JOIN partners p ON p.id = r.partner_id JOIN benefit_items b ON b.id = r.benefit_id
        WHERE r.status = 'Pending' AND p.tenant_id = $1 AND p.id = ANY($2::int[]) ORDER BY r.created_at`,
      [tenantId, partnerIds],
    ),
    db.many(
      `SELECT e.id, p.name AS partner, e.kind, e.points, e.reason, e.evidence, e.proof_file_name, e.created_at
         FROM points_entries e JOIN partners p ON p.id = e.partner_id
        WHERE e.status = 'Pending' AND p.tenant_id = $1 AND p.id = ANY($2::int[]) ORDER BY e.created_at`,
      [tenantId, partnerIds],
    ),
  ]);
  return {
    funding: await Promise.all(funding.map(async (f) => ({ ...publicFunding(f), available: (await partnerBudget(f.partnerId, f.id)).available }))),
    assets: assets.map(publicFunding),
    claims: claims.map(publicFunding),
    payments: payments.map(publicFunding),
    benefits,
    points,
  };
});
