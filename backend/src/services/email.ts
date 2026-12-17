import { env } from '../env';

interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailResult {
  sent: boolean;
  id?: string;
  reason?: 'not_configured' | 'failed';
  error?: string;
}

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const ROLE_LABELS: Record<string, string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super admin',
};

/** Send a transactional email using Resend's REST API. Fails gracefully if not configured. */
export async function sendEmail({ to, subject, html, text }: SendEmailOptions): Promise<EmailResult> {
  if (!env.resendApiKey) {
    console.warn(`[email] RESEND_API_KEY not configured; skipping "${subject}" to ${to}`);
    return { sent: false, reason: 'not_configured', error: 'RESEND_API_KEY is not configured in backend/.env (restart backend after adding it).' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.resendFrom,
        to: [to],
        subject,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`[email] Resend returned ${res.status} for ${to}: ${detail}`);
      return { sent: false, reason: 'failed', error: `Resend error (${res.status}): ${detail || res.statusText}` };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { sent: true, id: data.id };
  } catch (err) {
    console.error(`[email] Failed to send "${subject}" to ${to}:`, err);
    return { sent: false, reason: 'failed', error: err instanceof Error ? err.message : 'Network error sending email.' };
  }
}

function wrapLayout(title: string, bodyHtml: string) {
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e5ea;border-top:4px solid #e2231a;border-radius:8px;padding:28px;">
    <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#c81b12;">Lenovo Channel Studio</p>
    <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#111;">${esc(title)}</h1>
    ${bodyHtml}
    <hr style="border:0;border-top:1px solid #ececef;margin:24px 0 16px;" />
    <p style="margin:0;font-size:12px;color:#6e6e73;">This is an automated message from Lenovo Channel Studio. Do not reply to this email.</p>
  </div>
</body>
</html>`;
}

/** Send a login invite email with temporary password when an admin creates a user account. */
export async function sendLoginInviteEmail(opts: {
  to: string;
  name: string;
  role: string;
  partnerName?: string | null;
  temporaryPassword: string;
}): Promise<EmailResult> {
  const loginUrl = `${env.appUrl}/login?email=${encodeURIComponent(opts.to)}`;
  const roleLabel = ROLE_LABELS[opts.role] ?? opts.role;
  const orgLine = opts.partnerName ? ` for <strong>${esc(opts.partnerName)}</strong>` : '';
  const orgText = opts.partnerName ? ` for ${opts.partnerName}` : '';

  const html = wrapLayout(
    'Your Lenovo Channel Studio invite',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">Hi ${esc(opts.name)},</p>
     <p style="margin:0 0 16px;font-size:14px;line-height:1.55;">
       An account has been created for you as a <strong>${esc(roleLabel)}</strong>${orgLine}. Use the temporary password below to sign in:
     </p>
     <div style="background:#f5f5f7;border:1px solid #e5e5ea;border-radius:6px;padding:14px 16px;margin:0 0 18px;font-size:14px;line-height:1.6;">
       <div><strong>Email:</strong> ${esc(opts.to)}</div>
       <div><strong>Temporary password:</strong> <code style="background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #ddd;font-family:monospace;">${esc(opts.temporaryPassword)}</code></div>
     </div>
     <p style="margin:0 0 18px;">
       <a href="${esc(loginUrl)}" style="display:inline-block;background:#e2231a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px;">Sign in to Channel Studio</a>
     </p>
     <p style="margin:0;font-size:13px;line-height:1.5;color:#555;">
       Once signed in, you can change or reset your password anytime from your profile/settings page.
     </p>`,
  );

  const text = [
    `Hi ${opts.name},`,
    '',
    `Your Lenovo Channel Studio account (${roleLabel}${orgText}) is ready.`,
    '',
    `Sign in: ${loginUrl}`,
    `Email: ${opts.to}`,
    `Temporary password: ${opts.temporaryPassword}`,
    '',
    'Once signed in, you can reset your password anytime in your profile/settings.',
  ].join('\n');

  return sendEmail({
    to: opts.to,
    subject: 'Your invite to Lenovo Channel Studio',
    html,
    text,
  });
}

/** Notify an applicant when an admin approves or rejects their access request. */
export async function sendAccessDecisionEmail(opts: {
  to: string;
  name: string;
  role: string;
  partnerName?: string | null;
  decision: 'Approved' | 'Rejected';
  note?: string | null;
}): Promise<EmailResult> {
  const loginUrl = `${env.appUrl}/login?email=${encodeURIComponent(opts.to)}`;
  const roleLabel = ROLE_LABELS[opts.role] ?? opts.role;
  const orgLine = opts.partnerName ? ` (${esc(opts.partnerName)})` : '';

  if (opts.decision === 'Approved') {
    const html = wrapLayout(
      'Your access request has been approved',
      `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">Hi ${esc(opts.name)},</p>
       <p style="margin:0 0 18px;font-size:14px;line-height:1.55;">
         Your request to join Lenovo Channel Studio as a <strong>${esc(roleLabel)}</strong>${orgLine} has been approved. You can now sign in with the email and password you registered with.
       </p>
       <p style="margin:0;">
         <a href="${esc(loginUrl)}" style="display:inline-block;background:#e2231a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px;">Sign in to Channel Studio</a>
       </p>`,
    );
    const text = `Hi ${opts.name},\n\nYour Lenovo Channel Studio access request (${roleLabel}) has been approved.\nSign in at: ${loginUrl}`;
    return sendEmail({ to: opts.to, subject: 'Access approved: Lenovo Channel Studio', html, text });
  }

  const noteHtml = opts.note
    ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;"><strong>Reason:</strong> ${esc(opts.note)}</p>`
    : '';
  const html = wrapLayout(
    'Update on your access request',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">Hi ${esc(opts.name)},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.55;">
       Unfortunately, your request to join Lenovo Channel Studio as a <strong>${esc(roleLabel)}</strong> was not approved at this time.
     </p>
     ${noteHtml}`,
  );
  const text = `Hi ${opts.name},\n\nYour Lenovo Channel Studio access request (${roleLabel}) was not approved.${opts.note ? `\nReason: ${opts.note}` : ''}`;
  return sendEmail({ to: opts.to, subject: 'Access request update: Lenovo Channel Studio', html, text });
}

/** Send a 30-minute single-use password reset link. */
export async function sendPasswordResetEmail(opts: { to: string; name: string; resetUrl: string }): Promise<EmailResult> {
  const html = wrapLayout(
    'Reset your password',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">Hi ${esc(opts.name)},</p>
     <p style="margin:0 0 18px;font-size:14px;line-height:1.55;">
       We received a request to reset your Lenovo Channel Studio password. Click the button below to choose a new password (this link expires in 30 minutes):
     </p>
     <p style="margin:0 0 18px;">
       <a href="${esc(opts.resetUrl)}" style="display:inline-block;background:#e2231a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px;">Reset password</a>
     </p>
     <p style="margin:0;font-size:13px;line-height:1.5;color:#555;">
       If you didn’t request this, you can safely ignore this email.
     </p>`,
  );
  const text = [
    `Hi ${opts.name},`,
    '',
    'We received a request to reset your Lenovo Channel Studio password.',
    `Reset your password (expires in 30 minutes): ${opts.resetUrl}`,
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  return sendEmail({ to: opts.to, subject: 'Reset your Lenovo Channel Studio password', html, text });
}

/** Notify a partner organisation's primary contact with their workspace details and login credentials. */
export async function sendPartnerWelcomeEmail(opts: {
  to: string;
  contactName: string;
  partnerName: string;
  partnerCode: string;
  workspaceName?: string | null;
  segment: string;
  annualBudget: number;
  temporaryPassword: string;
}): Promise<EmailResult> {
  const portalName = opts.workspaceName ? `${opts.workspaceName} Channel Studio` : 'Channel Studio';
  const loginUrl = `${env.appUrl}/login?email=${encodeURIComponent(opts.to)}`;
  const budgetText = `£${Number(opts.annualBudget).toLocaleString('en-GB')}`;

  const html = wrapLayout(
    `Welcome to ${portalName}`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">Hi ${esc(opts.contactName)},</p>
     <p style="margin:0 0 16px;font-size:14px;line-height:1.55;">
       Your organisation <strong>${esc(opts.partnerName)}</strong> (${esc(opts.partnerCode)}) has been added to <strong>${esc(portalName)}</strong>, and your <strong>Partner marketer</strong> account is ready.
     </p>
     <div style="background:#f5f5f7;border:1px solid #e5e5ea;border-radius:6px;padding:14px 16px;margin:0 0 18px;font-size:14px;line-height:1.6;">
       <div><strong>Segment:</strong> ${esc(opts.segment)}</div>
       <div><strong>Annual MDF budget:</strong> ${esc(budgetText)}</div>
       <div><strong>Email:</strong> ${esc(opts.to)}</div>
       <div><strong>Temporary password:</strong> <code style="background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #ddd;font-family:monospace;">${esc(opts.temporaryPassword)}</code></div>
     </div>
     <p style="margin:0 0 18px;">
       <a href="${esc(loginUrl)}" style="display:inline-block;background:#e2231a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px;">Sign in to Channel Studio</a>
     </p>
     <p style="margin:0;font-size:13px;line-height:1.5;color:#555;">
       Once signed in, you can change your password anytime from your Profile page.
     </p>`,
  );

  const text = [
    `Hi ${opts.contactName},`,
    '',
    `Your organisation ${opts.partnerName} (${opts.partnerCode}) has been added to ${portalName}.`,
    `Segment: ${opts.segment}`,
    `Annual MDF budget: ${budgetText}`,
    '',
    `Sign in: ${loginUrl}`,
    `Email: ${opts.to}`,
    `Temporary password: ${opts.temporaryPassword}`,
    '',
    'Once signed in, you can change your password anytime from your Profile page.',
  ].join('\n');

  return sendEmail({
    to: opts.to,
    subject: `Your invite to ${portalName} (${opts.partnerName})`,
    html,
    text,
  });
}
