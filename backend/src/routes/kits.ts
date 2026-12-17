import { z } from 'zod';
import { db } from '../db';
import { auth, ownPartnerId, ownTenantId, role } from '../auth';
import { conflict, notFound, sendDownload } from '../lib/http';
import { Router } from '../lib/router';
import { audit } from '../services/audit';
import { readStored } from '../services/files';
import { brandName } from '../services/poeExport';

export const kitRoutes = new Router();

const kitBySlug = async (slug: string, tenantId: number) => {
  const kit = await db.maybe('SELECT * FROM campaign_kits WHERE slug = $1 AND tenant_id = $2', [slug, tenantId]);
  if (!kit) throw notFound('Campaign kit not found.');
  return kit;
};

kitRoutes.get('/', auth, (ctx) => {
  const isPartner = ctx.me.role === 'PARTNER' && ctx.me.partnerId;
  const tenantId = ownTenantId(ctx.me);
  if (isPartner) {
    return db.many(
      `SELECT k.*,
              (SELECT COUNT(*) FROM funding_requests f WHERE f.kit_id = k.id AND f.partner_id = $1 AND f.status <> 'Rejected')::int AS funding_count,
              EXISTS (SELECT 1 FROM funding_requests f WHERE f.kit_id = k.id AND f.partner_id = $1 AND f.status <> 'Rejected') AS in_use
         FROM campaign_kits k WHERE NOT k.archived AND k.tenant_id = $2 ORDER BY k.code`,
      [ctx.me.partnerId, tenantId],
    );
  }
  return db.many(
    `SELECT k.*,
            (SELECT COUNT(*) FROM funding_requests f JOIN partners p ON p.id = f.partner_id WHERE f.kit_id = k.id AND p.tenant_id = $1 AND f.status <> 'Rejected')::int AS funding_count,
            EXISTS (SELECT 1 FROM funding_requests f JOIN partners p ON p.id = f.partner_id WHERE f.kit_id = k.id AND p.tenant_id = $1 AND f.status <> 'Rejected') AS in_use
       FROM campaign_kits k WHERE NOT k.archived AND k.tenant_id = $1 ORDER BY k.code`,
    [tenantId],
  );
});

kitRoutes.get('/:slug', auth, async (ctx) => {
  const kit = await kitBySlug(ctx.params.slug, ownTenantId(ctx.me));
  const partnerId = ctx.me.partnerId;
  const [customisation, usedRow] = await Promise.all([
    partnerId
      ? db.maybe('SELECT company, contact_email, cta, url, updated_at FROM kit_customisations WHERE kit_id = $1 AND partner_id = $2', [kit.id, partnerId])
      : null,
    partnerId
      ? db.one<{ inUse: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM funding_requests WHERE kit_id = $1 AND partner_id = $2 AND status <> 'Rejected') AS in_use`,
          [kit.id, partnerId],
        )
      : { inUse: false },
  ]);
  return { kit: { ...kit, inUse: usedRow.inUse }, customisation: customisation ?? null };
});

const CustomBody = z.object({
  company: z.string().trim().min(1, 'Company name is required.').max(55),
  contactEmail: z.string().trim().email('Enter a valid email.'),
  cta: z.enum(['Register for the webinar', 'Book a conversation', 'Learn more']),
  url: z.string().trim().url('Enter a full URL, starting with https://').refine((u) => /^https?:\/\//.test(u), 'Use an http(s) URL.'),
});

kitRoutes.put('/:slug/customisation', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const kit = await kitBySlug(ctx.params.slug, ownTenantId(ctx.me));
  const b = CustomBody.parse(await ctx.json());
  await db.run(
    `INSERT INTO kit_customisations (kit_id, partner_id, company, contact_email, cta, url) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (kit_id, partner_id) DO UPDATE SET company=EXCLUDED.company, contact_email=EXCLUDED.contact_email, cta=EXCLUDED.cta, url=EXCLUDED.url, updated_at=now()`,
    [kit.id, partnerId, b.company, b.contactEmail, b.cta, b.url],
  );
  return { ok: true };
});

function buildCoBrandedPdf(
  brand: string,
  kitTitle: string,
  company: string,
  contactEmail: string,
  cta: string,
  url: string,
  description: string,
  meta: string,
): Buffer {
  const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, ' ').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  // Wrap description into ~78-char lines
  const words = description.split(/\s+/);
  const descLines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 78) {
      if (cur) descLines.push(cur);
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) descLines.push(cur);

  const ops: string[] = [
    // Lenovo red top bar
    '0.886 0.137 0.102 rg',
    '0 774 612 18 re f',
    // Light grey partner callout card
    '0.961 0.961 0.969 rg',
    '48 450 516 140 re f',
    // Red CTA button box
    '0.886 0.137 0.102 rg',
    '64 472 220 30 re f',
    // Brand eyebrow
    'BT /F2 11 Tf 0.725 0.110 0.078 rg 48 738 Td (' + esc(`${brand.toUpperCase()}  |  CO-BRANDED CAMPAIGN BRIEF`) + ') Tj ET',
    // Kit Title
    'BT /F2 22 Tf 0.102 0.102 0.102 rg 48 704 Td (' + esc(kitTitle) + ') Tj ET',
    // Partner subtitle
    'BT /F1 12 Tf 0.35 0.35 0.35 rg 48 680 Td (' + esc(`Prepared for ${company}`) + ') Tj ET',
    // Description lines
    ...descLines.slice(0, 4).map((l, i) => `BT /F1 11 Tf 0.2 0.2 0.2 rg 48 ${642 - i * 16} Td (${esc(l)}) Tj ET`),
    // Partner card content
    'BT /F2 12 Tf 0.102 0.102 0.102 rg 64 566 Td (' + esc(`Partner: ${company}`) + ') Tj ET',
    'BT /F1 11 Tf 0.25 0.25 0.25 rg 64 544 Td (' + esc(`Contact: ${contactEmail}`) + ') Tj ET',
    'BT /F1 11 Tf 0.25 0.25 0.25 rg 64 524 Td (' + esc(`Landing page: ${url}`) + ') Tj ET',
    // CTA button label (white on red)
    'BT /F2 11 Tf 1 1 1 rg 76 483 Td (' + esc(cta) + ') Tj ET',
    // Footer divider & meta
    '0.88 0.88 0.90 rg 48 92 516 1 re f',
    'BT /F1 9 Tf 0.45 0.45 0.45 rg 48 72 Td (' + esc(meta) + ') Tj ET',
  ];

  const stream = ops.join('\n');
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += o;
  }
  const xref = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

/** Downloads or previews an attached master asset file for a campaign kit. */
kitRoutes.get('/:slug/assets/:index/file', auth, async (ctx) => {
  const kit = await kitBySlug(ctx.params.slug, ownTenantId(ctx.me));
  const index = Number(ctx.params.index);
  const assets = (kit.assets ?? []) as { name: string; fileId?: string; fileName?: string; fileMime?: string }[];
  if (!Number.isInteger(index) || index < 0 || index >= assets.length) throw notFound('Kit asset not found.');
  const asset = assets[index];
  if (!asset.fileId || !asset.fileName) throw notFound('No master file attached to this asset.');

  let data: Buffer;
  try {
    data = await readStored(asset.fileId);
  } catch {
    throw notFound('Master file is missing from storage.');
  }

  const download = ctx.query.get('download') === '1';
  if (download && ctx.me.role === 'PARTNER') {
    await audit({ userId: ctx.me.id, tenantId: ctx.me.tenantId ?? undefined, entity: 'kit', entityId: kit.id, action: 'Exported', note: asset.name });
  }
  const mime = asset.fileMime || 'application/octet-stream';
  if (download) {
    sendDownload(ctx.res, data, asset.fileName, mime);
  } else {
    const safe = asset.fileName.replace(/["\r\n]/g, '_');
    ctx.res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': data.length,
      'Content-Disposition': `inline; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safe)}`,
    });
    ctx.res.end(data);
  }
  ctx.sent = true;
});

/** Exports the customised co-branded campaign brief as a PDF. Counts towards reporting. */
kitRoutes.get('/:slug/export', auth, role('PARTNER'), async (ctx) => {
  const partnerId = ownPartnerId(ctx.me);
  const kit = await kitBySlug(ctx.params.slug, ownTenantId(ctx.me));
  const custom = await db.maybe('SELECT * FROM kit_customisations WHERE kit_id = $1 AND partner_id = $2', [kit.id, partnerId]);
  if (!custom) throw conflict('Save your partner details before exporting.');
  await audit({ userId: ctx.me.id, tenantId: ctx.me.tenantId ?? undefined, entity: 'kit', entityId: kit.id, action: 'Exported' });
  const pdf = buildCoBrandedPdf(
    brandName,
    kit.title,
    custom.company,
    custom.contactEmail,
    custom.cta,
    custom.url,
    kit.description,
    `Audience: ${kit.audience} | Channel: ${kit.channel} | Approved source kit v${kit.version} (valid until ${kit.expiry})`,
  );
  sendDownload(ctx.res, pdf, `${kit.slug}-co-branded.pdf`, 'application/pdf');
  ctx.sent = true;
});
