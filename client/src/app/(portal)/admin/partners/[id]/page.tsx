import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { createUser, deletePartner, updatePartner } from '@/lib/actions';
import { dateLabel, money } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, Kv, PageHead } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { PartnerForm, QuickAddPartnerUserForm, type AdminPartner, type AdminWorkspace } from '../../shared';

export const metadata = { title: 'Manage organisation' };

export default async function EditPartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser('ADMIN');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [partner, workspaces] = await Promise.all([
    apiGet<AdminPartner>(`/admin/partners/${id}`),
    apiGet<AdminWorkspace[]>('/admin/workspaces'),
  ]);
  const users = partner.users ?? [];

  return (
    <>
      <div className="breadcrumb">
        <Link href="/admin/partners">Partner organisations</Link> / {partner.name}
      </div>
      <PageHead
        role={me.role}
        title={partner.name}
        sub={`${partner.code} · ${partner.focus}${partner.tenantName ? ` · ${partner.tenantName}` : ''} · Programme owner: ${partner.owner}`}
        action={<Badge>{partner.status}</Badge>}
      />

      <div className="grid">
        <div>
          <section className="panel">
            <h2>Organisation details</h2>
            <p className="muted small">Update profile, tier segment, solution focus and annual MDF budget.</p>
            <PartnerForm action={updatePartner.bind(null, partner.id)} partner={partner} workspaces={workspaces} />
          </section>
        </div>

        <div>
          <section className="panel">
            <div className="panelhead">
              <h3>Assigned team members</h3>
              <ModalTrigger
                label="＋ Add user"
                title={`Add user to ${partner.name}`}
                sub={`Create a partner marketer account tied to ${partner.name}.`}
              >
                <QuickAddPartnerUserForm partnerId={partner.id} tenantId={partner.tenantId} action={createUser} />
              </ModalTrigger>
            </div>
            <p className="muted small">Team members who can sign in and request funding for {partner.name}.</p>

            {users.length > 0 ? (
              <div className="tablewrap" style={{ marginTop: '12px' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Last sign-in</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.name}</strong>
                          <small>{u.email}</small>
                        </td>
                        <td>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                        <td>
                          <Badge>{u.active ? 'Active' : 'Deactivated'}</Badge>
                        </td>
                        <td>
                          <Link href={`/admin/users/${u.id}`}>Manage →</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: '16px 0' }}>
                <p className="muted small" style={{ margin: 0 }}>
                  No team members assigned yet. Click <strong>"＋ Add user"</strong> above to onboard a marketer.
                </p>
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Budget & programme overview</h3>
            <Kv k="Organisation code" v={partner.code} />
            <Kv k="Segment tier" v={partner.segment} />
            <Kv k="Solution focus" v={partner.focus} />
            <Kv k="Annual MDF budget" v={money(partner.annualBudget)} />
            <Kv k="Primary contact" v={`${partner.contact} (${partner.email})`} />
            <Kv k="Status" v={<Badge>{partner.status}</Badge>} />
          </section>

          <section className="panel">
            <h3>Organisation removal</h3>
            {Number(partner.fundingCount || 0) > 0 ? (
              <div>
                <p className="muted small">
                  This organisation has <strong>{partner.fundingCount} historical funding request(s)</strong> and cannot be permanently deleted to preserve financial audit compliance.
                </p>
                <p className="muted small" style={{ margin: 0 }}>
                  To conclude business and prevent new submissions, set the status to <strong>Archived</strong> in organisation details above.
                </p>
              </div>
            ) : (
              <div>
                <p className="muted small">
                  Permanently delete this partner organisation and any assigned users. This action cannot be undone.
                </p>
                <ActionForm
                  action={deletePartner.bind(null, partner.id)}
                  confirm={`Are you sure you want to permanently delete "${partner.name}"? This cannot be undone.`}
                >
                  <Submit danger>Delete organisation</Submit>
                </ActionForm>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
