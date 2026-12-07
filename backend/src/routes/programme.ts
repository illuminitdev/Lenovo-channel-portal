import fs from 'fs';
import { z } from 'zod';
import { db } from '../db';
import { assertPartnerAccess, auth, ownPartnerId, ownTenantId, role, type AuthUser } from '../auth';
import { badRequest, conflict, notFound, sendDownload } from '../lib/http';
import { Router, type Ctx } from '../lib/router';
import { audit } from '../services/audit';
import { readStored, removeStored, saveOptionalSingleUpload, type Saved } from '../services/files';
import { settings } from '../services/settings';

/** Partner network, benefits and rewards. */
export const programmeRoutes = new Router();

async function pointsFor(partnerId: number) {
  const row = await db.one(
    `SELECT COALESCE(SUM(points) FILTER (WHERE status IN ('Approved', 'Scheduled', 'Completed')), 0)::int AS balance,
            COALESCE(SUM(-points) FILTER (WHERE status = 'Pending' AND kind = 'redeem'), 0)::int AS reserved
       FROM points_entries WHERE partner_id = $1`,
    [partnerId],
  );
  return { balance: row.balance as number, available: (row.balance - row.reserved) as number };
}

const partnerIdParam = (ctx: Ctx, user: AuthUser) => (ctx.params.id === 'me' ? ownPartnerId(user) : ctx.param('id'));

// ---------- Partners ----------

programmeRoutes.get('/partners', auth, role('REVIEWER'), (ctx) =>
  db.many(
    `SELECT p.*,
            COALESCE((SELECT SUM(points) FROM points_entries e WHERE e.partner_id = p.id AND e.status IN ('Approved', 'Scheduled', 'Completed')), 0)::int AS points,
            (SELECT COUNT(*) FROM benefit_requests r WHERE r.partner_id = p.id AND r.status = 'Pending')::int AS pending_benefits
       FROM partners p WHERE p.tenant_id = $1 AND p.id = ANY($2::int[]) ORDER BY p.code`,
    [ownTenantId(ctx.me), ctx.me.assignedPartnerIds],
  ),
);

programmeRoutes.get('/partners/:id', auth, async (ctx) => {
  const id = partnerIdParam(ctx, ctx.me);
  const tenantId = ownTenantId(ctx.me);
  const partner = await db.maybe('SELECT * FROM partners WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!partner) throw notFound('Partner not found.');
  assertPartnerAccess(ctx.me, partner.id);
  return { ...partner, points: (await pointsFor(partner.id)).balance };
});

const ProfileBody = z.object({
  name: z.string().trim().min(1).max(80),
  contact: z.string().trim().min(1).max(80),
  email: z.string().trim().email(),
  focus: z.enum(['ThinkPad workplace', 'ThinkSystem infrastructure', 'ThinkStation creators']),
  goal: z.string().trim().min(1).max(500),
});

programmeRoutes.put('/partners/:id', auth, async (ctx) => {
  const id = partnerIdParam(ctx, ctx.me);
  const tenantId = ownTenantId(ctx.me);
  assertPartnerAccess(ctx.me, id);
  const b = ProfileBody.parse(await ctx.json());
  const n = await db.run('UPDATE partners SET name=$1, contact=$2, email=$3, focus=$4, goal=$5 WHERE id=$6 AND tenant_id=$7', [
    b.name,
    b.contact,
    b.email,
    b.focus,
    b.goal,
    id,
    tenantId,
  ]);
  if (!n) throw notFound('Partner not found.');
  await audit({ userId: ctx.me.id, tenantId, entity: 'partner', entityId: id, action: 'Profile updated' });
  return { ok: true };
});

// ---------- Benefits ----------

function currentQuarter() {
  const d = new Date();
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

programmeRoutes.get('/benefits', auth, async (ctx) => {
  const user = ctx.me;
  const tenantId = ownTenantId(user);
  const quarter = currentQuarter();
  const partner = user.partnerId ? await db.maybe('SELECT segment FROM partners WHERE id = $1 AND tenant_id = $2', [user.partnerId, tenantId]) : undefined;
  const items = await db.many('SELECT * FROM benefit_items ORDER BY id');
  const usedRows = user.partnerId
    ? await db.many<{ benefitId: number; used: number }>(
        `SELECT benefit_id, COUNT(*)::int AS used
           FROM benefit_requests
          WHERE partner_id = $1 AND quarter = $2 AND status <> 'Rejected'
          GROUP BY benefit_id`,
        [user.partnerId, quarter],
      )
    : [];
  const usedMap = new Map(usedRows.map((u) => [u.benefitId, u.used]));
  const requests = await db.many(
    `SELECT r.id, b.name AS benefit, p.name AS partner, r.note, r.quarter, r.status,
            r.decision_note, r.scheduled_date, r.meeting_link, r.completed_at, r.created_at
       FROM benefit_requests r JOIN benefit_items b ON b.id = r.benefit_id JOIN partners p ON p.id = r.partner_id
      WHERE p.tenant_id = $1 ${
        user.role === 'PARTNER' ? 'AND r.partner_id = $2' : user.role === 'REVIEWER' ? 'AND r.partner_id = ANY($2::int[])' : ''
      }
      ORDER BY r.created_at DESC`,
    user.role === 'PARTNER' ? [tenantId, user.partnerId] : user.role === 'REVIEWER' ? [tenantId, user.assignedPartnerIds] : [tenantId],
  );
  return {
    quarter,
    items: items.map((b) => {
      const usedThisQuarter = usedMap.get(b.id) ?? 0;
      const quarterlyLimit = (b.quarterlyLimit as number | null) ?? null;
      return {
        ...b,
        quarterlyLimit,
        usedThisQuarter,
        limitReached: quarterlyLimit !== null && usedThisQuarter >= quarterlyLimit,
        eligible: !partner || b.segment === 'All' || b.segment === partner.segment,
      };
    }),
    requests,
  };
});

programmeRoutes.post('/benefits/:id/request', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const { note } = z.object({ note: z.string().trim().min(1, 'Tell us what you need.').max(500) }).parse(await ctx.json());
  const benefit = await db.maybe('SELECT * FROM benefit_items WHERE id = $1', [ctx.param('id')]);
  if (!benefit) throw notFound('Benefit not found.');
  const partner = await db.one('SELECT segment FROM partners WHERE id = $1', [partnerId]);
  if (benefit.segment !== 'All' && benefit.segment !== partner.segment) throw badRequest(`This benefit is for ${benefit.segment} partners.`);
  if (await db.maybe(`SELECT 1 FROM benefit_requests WHERE partner_id=$1 AND benefit_id=$2 AND status='Pending'`, [partnerId, benefit.id]))
    throw conflict('You already have a pending request for this benefit.');

  const quarter = currentQuarter();
  const limit = benefit.quarterlyLimit as number | null;
  if (limit !== null) {
    const row = await db.one<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM benefit_requests WHERE partner_id = $1 AND benefit_id = $2 AND quarter = $3 AND status <> 'Rejected'`,
      [partnerId, benefit.id, quarter],
    );
    if (row.n >= limit) {
      throw conflict(`Quarterly limit reached for ${benefit.name} (${limit} per quarter in ${quarter}).`);
    }
  }

  const saved = await db.one('INSERT INTO benefit_requests (partner_id, benefit_id, note, quarter) VALUES ($1,$2,$3,$4) RETURNING id', [
    partnerId,
    benefit.id,
    note,
    quarter,
  ]);
  await audit({ userId: ctx.me.id, tenantId: ownTenantId(ctx.me), entity: 'benefit', entityId: saved.id, action: 'Requested', toStatus: 'Pending' });
  ctx.status = 201;
  return saved;
});

const Decision = z.object({ decision: z.enum(['Approved', 'Rejected']), note: z.string().trim().max(500).default('') });

const BenefitDecision = z.object({
  decision: z.enum(['Approved', 'Rejected']),
  note: z.string().trim().max(500).default(''),
  scheduledDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.').optional().or(z.literal('')),
  meetingLink: z
    .string()
    .trim()
    .url('Enter a valid URL starting with https://')
    .refine((u) => /^https?:\/\//.test(u), 'Use an http(s) URL.')
    .optional()
    .or(z.literal('')),
});

programmeRoutes.post('/benefits/requests/:id/decision', auth, role('REVIEWER'), async (ctx) => {
  const { decision, note, scheduledDate, meetingLink } = BenefitDecision.parse(await ctx.json());
  const tenantId = ownTenantId(ctx.me);
  const r = await db.maybe(
    `SELECT r.id, r.partner_id, r.status FROM benefit_requests r JOIN partners p ON p.id = r.partner_id WHERE r.id = $1 AND p.tenant_id = $2`,
    [ctx.param('id'), tenantId],
  );
  if (!r) throw notFound();
  assertPartnerAccess(ctx.me, r.partnerId);
  if (r.status !== 'Pending') throw conflict('Only pending requests can be decided.');
  if (decision === 'Rejected' && !note) throw badRequest('Give the partner a reason.');

  const nextStatus = decision === 'Approved' && (scheduledDate || meetingLink) ? 'Scheduled' : decision;
  await db.run(
    `UPDATE benefit_requests SET status=$1, decision_note=$2, scheduled_date=$3, meeting_link=$4 WHERE id=$5`,
    [nextStatus, note || null, decision === 'Approved' ? scheduledDate || null : null, decision === 'Approved' ? meetingLink || null : null, r.id],
  );
  await audit({ userId: ctx.me.id, tenantId, entity: 'benefit', entityId: r.id, action: `Decision: ${nextStatus}`, fromStatus: 'Pending', toStatus: nextStatus, note });
  return { ok: true };
});

const BenefitProgress = z.object({
  status: z.enum(['Scheduled', 'Completed']),
  scheduledDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.').optional().or(z.literal('')),
  meetingLink: z
    .string()
    .trim()
    .url('Enter a valid URL starting with https://')
    .refine((u) => /^https?:\/\//.test(u), 'Use an http(s) URL.')
    .optional()
    .or(z.literal('')),
  note: z.string().trim().max(500).default(''),
});

programmeRoutes.post('/benefits/requests/:id/progress', auth, role('REVIEWER'), async (ctx) => {
  const b = BenefitProgress.parse(await ctx.json());
  const tenantId = ownTenantId(ctx.me);
  const r = await db.maybe(
    `SELECT r.id, r.partner_id, r.status, r.scheduled_date, r.meeting_link, r.decision_note
       FROM benefit_requests r JOIN partners p ON p.id = r.partner_id
      WHERE r.id = $1 AND p.tenant_id = $2`,
    [ctx.param('id'), tenantId],
  );
  if (!r) throw notFound();
  assertPartnerAccess(ctx.me, r.partnerId);
  if (!['Approved', 'Scheduled'].includes(r.status)) throw conflict('Only approved or scheduled benefit requests can be updated.');

  const scheduledDate = b.scheduledDate || r.scheduledDate || null;
  const meetingLink = b.meetingLink || r.meetingLink || null;
  const decisionNote = b.note || r.decisionNote || null;

  await db.run(
    `UPDATE benefit_requests
        SET status = $1,
            scheduled_date = $2,
            meeting_link = $3,
            decision_note = $4,
            completed_at = CASE WHEN $1 = 'Completed' THEN now() ELSE completed_at END
      WHERE id = $5`,
    [b.status, scheduledDate, meetingLink, decisionNote, r.id],
  );
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'benefit',
    entityId: r.id,
    action: b.status === 'Completed' ? 'Marked completed' : 'Session scheduled',
    fromStatus: r.status,
    toStatus: b.status,
    note: b.note || scheduledDate || null,
  });
  return { ok: true };
});

// ---------- Rewards ----------

programmeRoutes.get('/rewards', auth, async (ctx) => {
  const tenantId = ownTenantId(ctx.me);
  const items = await db.many('SELECT * FROM reward_items ORDER BY cost');
  const pointsPerActivity = settings(tenantId, ctx.me.partnerId).pointsPerActivity;
  if (ctx.me.role !== 'PARTNER') {
    const redemptions = await db.many(
      `SELECT e.id, p.name AS partner, e.points, e.reason, e.status, e.decision_note,
              e.scheduled_date, e.meeting_link, e.completed_at, e.created_at
         FROM points_entries e JOIN partners p ON p.id = e.partner_id
        WHERE p.tenant_id = $1 AND e.kind = 'redeem' AND e.status <> 'Pending' ${
          ctx.me.role === 'REVIEWER' ? 'AND e.partner_id = ANY($2::int[])' : ''
        }
        ORDER BY e.created_at DESC, e.id DESC`,
      ctx.me.role === 'REVIEWER' ? [tenantId, ctx.me.assignedPartnerIds] : [tenantId],
    );
    return { items, pointsPerActivity, balance: null, available: null, entries: [], redemptions };
  }
  const { balance, available } = await pointsFor(ctx.me.partnerId!);
  const entries = await db.many(
    `SELECT id, kind, points, reason, evidence, status, decision_note, scheduled_date, meeting_link, completed_at, proof_file_name, created_at
       FROM points_entries WHERE partner_id = $1 ORDER BY created_at DESC, id DESC`,
    [ctx.me.partnerId],
  );
  return { items, pointsPerActivity, balance, available, entries, redemptions: [] };
});

programmeRoutes.post('/rewards/earn', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const tenantId = ownTenantId(ctx.me);
  const isMultipart = String(ctx.req.headers['content-type'] ?? '').includes('multipart/form-data');

  let activity = '';
  let evidence = '';
  let uploaded: Saved | null = null;

  if (isMultipart) {
    const form = await ctx.form();
    activity = String(form.get('activity') ?? '').trim();
    evidence = String(form.get('evidence') ?? '').trim();
    uploaded = await saveOptionalSingleUpload(form, 'file', `rewards/${partnerId}`);
  } else {
    const raw = (await ctx.json()) as { activity?: unknown; evidence?: unknown };
    activity = String(raw.activity ?? '').trim();
    evidence = String(raw.evidence ?? '').trim();
  }

  try {
    const parsed = z
      .object({
        activity: z.string().min(1, 'Name the activity.').max(120),
        evidence: z.string().max(500),
      })
      .parse({ activity, evidence });
    if (!parsed.evidence && !uploaded) {
      throw badRequest('Describe the evidence or attach a proof file.');
    }

    const saved = await db.one(
      `INSERT INTO points_entries (partner_id, kind, points, reason, evidence, proof_file_name, proof_stored_as, proof_mime)
       VALUES ($1, 'earn', $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        partnerId,
        settings(tenantId, partnerId).pointsPerActivity,
        parsed.activity,
        parsed.evidence || (uploaded ? `Attached: ${uploaded.name}` : ''),
        uploaded?.name ?? null,
        uploaded?.storedAs ?? null,
        uploaded?.mime ?? null,
      ],
    );
    await audit({ userId: ctx.me.id, tenantId, entity: 'points', entityId: saved.id, action: 'Earn submitted', toStatus: 'Pending' });
    ctx.status = 201;
    return saved;
  } catch (err) {
    if (uploaded) removeStored(uploaded.storedAs);
    throw err;
  }
});

programmeRoutes.delete('/rewards/entries/:id/proof', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe(
    'SELECT id, kind, status, evidence, proof_stored_as FROM points_entries WHERE id = $1 AND partner_id = $2',
    [id, partnerId],
  );
  if (!existing) throw notFound('Points entry not found.');
  if (existing.kind !== 'earn' || existing.status !== 'Pending') {
    throw conflict('Only pending earn submissions can be updated.');
  }
  if (!existing.proofStoredAs) throw notFound('No proof file attached.');
  if (!existing.evidence) throw badRequest('Add evidence text before removing the proof file.');

  await db.run('UPDATE points_entries SET proof_file_name = NULL, proof_stored_as = NULL, proof_mime = NULL WHERE id = $1', [id]);
  removeStored(existing.proofStoredAs);
  await audit({ userId: ctx.me.id, tenantId: ownTenantId(ctx.me), entity: 'points', entityId: id, action: 'Proof removed' });
  return { ok: true };
});

programmeRoutes.get('/rewards/entries/:id/proof', auth, async (ctx) => {
  const tenantId = ownTenantId(ctx.me);
  const e = await db.maybe(
    `SELECT e.partner_id, e.proof_file_name, e.proof_stored_as, e.proof_mime
       FROM points_entries e JOIN partners p ON p.id = e.partner_id
      WHERE e.id = $1 AND p.tenant_id = $2`,
    [ctx.param('id'), tenantId],
  );
  if (!e || !e.proofStoredAs || !e.proofFileName) throw notFound('Proof file not found.');
  assertPartnerAccess(ctx.me, e.partnerId);
  sendDownload(ctx.res, await readStored(e.proofStoredAs), e.proofFileName, e.proofMime || 'application/octet-stream');
  ctx.sent = true;
});

programmeRoutes.put('/rewards/entries/:id', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe(
    'SELECT id, kind, status, proof_file_name, proof_stored_as, proof_mime FROM points_entries WHERE id = $1 AND partner_id = $2',
    [id, partnerId],
  );
  if (!existing) throw notFound('Points entry not found.');
  if (existing.kind !== 'earn' || existing.status !== 'Pending') {
    throw conflict('Only pending earn submissions can be edited.');
  }
  const form = await ctx.form();
  const activity = String(form.get('activity') ?? '').trim();
  const evidence = String(form.get('evidence') ?? '').trim();
  if (!activity) throw badRequest('Describe the activity.');
  if (activity.length > 140) throw badRequest('Activity must be 140 characters or less.');
  if (evidence.length > 500) throw badRequest('Evidence must be 500 characters or less.');

  const uploaded = await saveOptionalSingleUpload(form, 'file', `rewards/${partnerId}`);
  if (!evidence && !uploaded && !existing.proofStoredAs) {
    throw badRequest('Provide evidence or attach a proof file.');
  }

  try {
    await db.run(
      'UPDATE points_entries SET reason = $1, evidence = $2, proof_file_name = $3, proof_stored_as = $4, proof_mime = $5 WHERE id = $6',
      [
        activity,
        evidence || null,
        uploaded ? uploaded.name : existing.proofFileName,
        uploaded ? uploaded.storedAs : existing.proofStoredAs,
        uploaded ? uploaded.mime : existing.proofMime,
        id,
      ],
    );
    if (uploaded && existing.proofStoredAs) removeStored(existing.proofStoredAs);
    await audit({ userId: ctx.me.id, tenantId: ownTenantId(ctx.me), entity: 'points', entityId: id, action: 'Earn updated', note: activity });
    return { ok: true };
  } catch (err) {
    if (uploaded) removeStored(uploaded.storedAs);
    throw err;
  }
});

programmeRoutes.delete('/rewards/entries/:id/proof', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe(
    'SELECT id, kind, status, evidence, proof_stored_as FROM points_entries WHERE id = $1 AND partner_id = $2',
    [id, partnerId],
  );
  if (!existing) throw notFound('Points entry not found.');
  if (existing.kind !== 'earn' || existing.status !== 'Pending') {
    throw conflict('Only pending earn submissions can be updated.');
  }
  if (!existing.proofStoredAs) throw notFound('No proof file attached.');
  if (!existing.evidence) throw badRequest('Add evidence text before removing the proof file.');

  await db.run('UPDATE points_entries SET proof_file_name = NULL, proof_stored_as = NULL, proof_mime = NULL WHERE id = $1', [id]);
  removeStored(existing.proofStoredAs);
  await audit({ userId: ctx.me.id, tenantId: ownTenantId(ctx.me), entity: 'points', entityId: id, action: 'Proof removed' });
  return { ok: true };
});

programmeRoutes.delete('/rewards/entries/:id', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const id = ctx.param('id');
  const existing = await db.maybe(
    'SELECT id, kind, status, proof_stored_as FROM points_entries WHERE id = $1 AND partner_id = $2',
    [id, partnerId],
  );
  if (!existing) throw notFound('Points entry not found.');
  if (existing.kind !== 'earn' || existing.status !== 'Pending') {
    throw conflict('Only pending earn submissions can be deleted.');
  }
  await db.run('DELETE FROM points_entries WHERE id = $1', [id]);
  if (existing.proofStoredAs) removeStored(existing.proofStoredAs);
  await audit({ userId: ctx.me.id, tenantId: ownTenantId(ctx.me), entity: 'points', entityId: id, action: 'Earn withdrawn' });
  return { ok: true };
});

programmeRoutes.post('/rewards/:id/redeem', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const reward = await db.maybe('SELECT * FROM reward_items WHERE id = $1', [ctx.param('id')]);
  if (!reward) throw notFound('Reward not found.');
  const { available } = await pointsFor(partnerId);
  if (available < reward.cost) throw badRequest(`Not enough points: ${available} available, ${reward.cost} needed.`);
  const saved = await db.one(`INSERT INTO points_entries (partner_id, kind, points, reason, reward_id) VALUES ($1, 'redeem', $2, $3, $4) RETURNING id`, [
    partnerId,
    -reward.cost,
    `Redeem: ${reward.name}`,
    reward.id,
  ]);
  await audit({ userId: ctx.me.id, entity: 'points', entityId: saved.id, action: 'Redemption requested', toStatus: 'Pending' });
  ctx.status = 201;
  return saved;
});

programmeRoutes.post('/rewards/entries/:id/decision', auth, role('REVIEWER'), async (ctx) => {
  const { decision, note, scheduledDate, meetingLink } = BenefitDecision.parse(await ctx.json());
  const tenantId = ownTenantId(ctx.me);
  const e = await db.maybe(
    `SELECT e.* FROM points_entries e JOIN partners p ON p.id = e.partner_id WHERE e.id = $1 AND p.tenant_id = $2`,
    [ctx.param('id'), tenantId],
  );
  if (!e) throw notFound();
  assertPartnerAccess(ctx.me, e.partnerId);
  if (e.status !== 'Pending') throw conflict('Only pending entries can be decided.');
  if (decision === 'Rejected' && !note) throw badRequest('Give the partner a reason.');
  if (decision === 'Approved' && e.kind === 'redeem' && (await pointsFor(e.partnerId)).balance + e.points < 0) throw conflict('The partner no longer has enough points.');

  const isScheduledRedeem = decision === 'Approved' && e.kind === 'redeem' && (scheduledDate || meetingLink);
  const nextStatus = isScheduledRedeem ? 'Scheduled' : decision;
  await db.run(
    `UPDATE points_entries SET status=$1, decision_note=$2, scheduled_date=$3, meeting_link=$4 WHERE id=$5`,
    [
      nextStatus,
      note || null,
      decision === 'Approved' && e.kind === 'redeem' ? scheduledDate || null : null,
      decision === 'Approved' && e.kind === 'redeem' ? meetingLink || null : null,
      e.id,
    ],
  );
  await audit({ userId: ctx.me.id, tenantId, entity: 'points', entityId: e.id, action: `Decision: ${nextStatus}`, fromStatus: 'Pending', toStatus: nextStatus, note });
  return { ok: true };
});

programmeRoutes.post('/rewards/entries/:id/progress', auth, role('REVIEWER'), async (ctx) => {
  const b = BenefitProgress.parse(await ctx.json());
  const tenantId = ownTenantId(ctx.me);
  const e = await db.maybe(
    `SELECT e.* FROM points_entries e JOIN partners p ON p.id = e.partner_id WHERE e.id = $1 AND p.tenant_id = $2`,
    [ctx.param('id'), tenantId],
  );
  if (!e) throw notFound();
  assertPartnerAccess(ctx.me, e.partnerId);
  if (e.kind !== 'redeem') throw badRequest('Only reward redemptions can be scheduled or completed.');
  if (!['Approved', 'Scheduled'].includes(e.status)) throw conflict('Only approved or scheduled redemptions can be updated.');

  const scheduledDate = b.scheduledDate || e.scheduledDate || null;
  const meetingLink = b.meetingLink || e.meetingLink || null;
  const decisionNote = b.note || e.decisionNote || null;

  await db.run(
    `UPDATE points_entries
        SET status = $1,
            scheduled_date = $2,
            meeting_link = $3,
            decision_note = $4,
            completed_at = CASE WHEN $1 = 'Completed' THEN now() ELSE completed_at END
      WHERE id = $5`,
    [b.status, scheduledDate, meetingLink, decisionNote, e.id],
  );
  await audit({
    userId: ctx.me.id,
    tenantId,
    entity: 'points',
    entityId: e.id,
    action: b.status === 'Completed' ? 'Reward completed' : 'Reward scheduled',
    fromStatus: e.status,
    toStatus: b.status,
    note: b.note || scheduledDate || null,
  });
  return { ok: true };
});
