import { db, type Row } from '../db';
import { EVIDENCE_KINDS, METRIC_FIELDS, claimLimit, resultsProblem, type CampaignType, type EvidenceKind } from './rules';

/**
 * Loads funding requests with partner, campaign, files and claim, and returns the one
 * shape every list and detail screen uses. `where` is a SQL condition on alias `f`.
 */
export async function loadFunding(where: string, params: unknown[] = [], orderBy = 'f.date DESC, f.id DESC') {
  const rows = await db.many(
    `SELECT f.*, p.name AS partner_name, p.code AS partner_code, p.tenant_id,
            k.slug AS kit_slug, k.title AS kit_title, k.type AS kit_type, k.channel AS kit_channel,
            k.audience AS kit_audience, k.prep_time AS kit_prep_time
       FROM funding_requests f
       JOIN partners p ON p.id = f.partner_id
       LEFT JOIN campaign_kits k ON k.id = f.kit_id
      WHERE ${where}
      ORDER BY ${orderBy}`,
    params,
  );
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  // Campaigns, their files and claims in parallel (one round trip instead of three).
  const [campaigns, files, claims] = await Promise.all([
    db.many('SELECT * FROM campaigns WHERE funding_id = ANY($1::int[])', [ids]),
    db.many('SELECT cf.* FROM campaign_files cf JOIN campaigns c ON c.id = cf.campaign_id WHERE c.funding_id = ANY($1::int[]) ORDER BY cf.id', [ids]),
    db.many('SELECT cl.* FROM claims cl JOIN campaigns c ON c.id = cl.campaign_id WHERE c.funding_id = ANY($1::int[])', [ids]),
  ]);
  return rows.map((f) => {
    const c = campaigns.find((x) => x.fundingId === f.id);
    return serialize(f, c, c ? files.filter((x) => x.campaignId === c.id) : [], c ? claims.find((x) => x.campaignId === c.id) : undefined);
  });
}

/** Stored file names, for building downloads and exports. Never sent to clients. */
export async function storedFiles(campaignId: number) {
  return db.many<{ id: number; storedAs: string; kind: string; name: string; size: number }>(
    'SELECT id, stored_as, kind, name, size FROM campaign_files WHERE campaign_id = $1',
    [campaignId],
  );
}

const fileOut = (f: Row) => ({
  id: f.id as number,
  kind: f.kind as string,
  /** file = uploaded file; link = URL; text = pasted copy. Only campaign assets use link and text. */
  format: (f.format ?? 'file') as 'file' | 'link' | 'text',
  name: f.name as string,
  size: f.size as number,
  mime: f.mime as string,
  url: (f.url ?? null) as string | null,
  body: (f.body ?? null) as string | null,
  uploadedAt: f.uploadedAt as Date,
});

function serialize(f: Row, c: Row | undefined, files: Row[], claim: Row | undefined) {
  const metrics: Record<string, number> = c?.metrics ?? {};
  const resultsReady = !!c && c.actualSpend !== null && !resultsProblem(f.type, metrics, c.actualSpend);
  const assets = files.filter((x) => x.kind === 'asset');
  const evidence = Object.fromEntries(EVIDENCE_KINDS.map((k) => [k, files.filter((x) => x.kind === k).map(fileOut)])) as Record<EvidenceKind, ReturnType<typeof fileOut>[]>;
  const assetsApproved = !!c && c.assetStatus === 'Approved' && assets.length > 0;
  return {
    id: f.id as number,
    code: f.code as string,
    tenantId: f.tenantId as number,
    partnerId: f.partnerId as number,
    partner: { id: f.partnerId as number, name: f.partnerName as string, code: f.partnerCode as string },
    kitId: f.kitId as number | null,
    kit: f.kitId
      ? {
          id: f.kitId as number,
          slug: f.kitSlug as string,
          title: f.kitTitle as string,
          type: f.kitType as string,
          channel: f.kitChannel as string,
          audience: f.kitAudience as string,
          prepTime: f.kitPrepTime as string,
        }
      : null,
    title: f.title as string,
    quarter: f.quarter as string,
    date: f.date as string,
    type: f.type as string,
    objective: f.objective as string,
    eligibleCost: f.eligibleCost as number,
    amount: f.amount as number,
    status: f.status as string,
    feedback: f.feedback as string | null,
    submittedBy: f.submittedBy as number | null,
    submittedAt: f.submittedAt as Date | null,
    decidedAt: f.decidedAt as Date | null,
    updatedAt: f.updatedAt as Date,
    campaign: c
      ? {
          id: c.id as number,
          startedAt: c.startedAt as Date,
          completedAt: c.completedAt as Date | null,
          metrics,
          metricFields: METRIC_FIELDS[f.type as CampaignType] ?? [],
          actualSpend: c.actualSpend as number | null,
          resultsReady,
          assetStatus: c.assetStatus as string,
          assetVersion: c.assetVersion as number,
          assetNote: c.assetNote as string | null,
          assetBy: c.assetBy as number | null,
          assetsApproved,
          assets: assets.map(fileOut),
          evidence,
          evidenceComplete: EVIDENCE_KINDS.every((k) => evidence[k].length > 0),
          claim: claim
            ? {
                id: claim.id as number,
                code: claim.code as string,
                amount: claim.amount as number | null,
                attested: claim.attested as boolean,
                status: claim.status as string,
                note: claim.note as string | null,
                submittedBy: claim.submittedBy as number | null,
                submittedAt: claim.submittedAt as Date | null,
                decidedAt: claim.decidedAt as Date | null,
                paymentRef: claim.paymentRef as string | null,
                paidAt: claim.paidAt as string | null,
                limit: claimLimit(f.amount, c.actualSpend, f.tenantId as number, f.partnerId as number),
              }
            : null,
        }
      : null,
  };
}

export type FundingOut = ReturnType<typeof serialize>;

/** Strips internal ids (who submitted) before sending to clients. */
export function publicFunding(f: FundingOut) {
  const { submittedBy: _s, ...rest } = f;
  return {
    ...rest,
    campaign: rest.campaign
      ? { ...rest.campaign, assetBy: undefined, claim: rest.campaign.claim ? { ...rest.campaign.claim, submittedBy: undefined } : null }
      : null,
  };
}
