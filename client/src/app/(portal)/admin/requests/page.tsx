import { apiGet } from '@/lib/api';
import { dateLabel } from '@/lib/format';
import { decideAccessRequest } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { Badge, FilterBar, Metric, PageHead } from '@/components/ui';
import { AutoSubmitSelect } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { DecisionForm } from '@/components/DecisionForm';
import type { AccessRequest, AdminPartner } from '../shared';

export const metadata = { title: 'Access requests' };

type Params = { q?: string; status?: string; role?: string };

const ROLE_LABEL: Record<'PARTNER' | 'REVIEWER', string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
};

export default async function AdminRequestsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const status = params.status ?? '';
  const roleFilter = params.role ?? '';

  const [all, partners] = await Promise.all([
    apiGet<AccessRequest[]>('/admin/requests'),
    apiGet<AdminPartner[]>('/admin/partners'),
  ]);
  const filtered = all.filter(
    (r) =>
      `${r.name} ${r.email} ${r.companyName ?? ''} ${r.tenantName ?? ''}`.toLowerCase().includes(q) &&
      (!status || r.status === status) &&
      (!roleFilter || r.requestedRole === roleFilter),
  );

  const pendingCount = all.filter((r) => r.status === 'Pending').length;
  const approvedCount = all.filter((r) => r.status === 'Approved').length;
  const rejectedCount = all.filter((r) => r.status === 'Rejected').length;

  return (
    <>
      <PageHead
        role={me.role}
        title="Access requests"
        sub="Review partner and reviewer signup requests. Approving creates the user account."
      />

      <div className="metrics">
        <Metric label="Pending" value={pendingCount} note="Waiting for approval" />
        <Metric label="Approved" value={approvedCount} note="Accounts provisioned" />
        <Metric label="Rejected" value={rejectedCount} note="Declined requests" />
      </div>

      <FilterBar action="/admin/requests">
        <input name="q" aria-label="Search requests" placeholder="Search name, email, company or workspace" defaultValue={params.q ?? ''} />
        <AutoSubmitSelect
          name="role"
          label="Role"
          value={roleFilter}
          options={[
            ['', 'All roles'],
            ['PARTNER', 'Partner marketer'],
            ['REVIEWER', 'Programme reviewer'],
          ]}
        />
        <AutoSubmitSelect
          name="status"
          label="Status"
          value={status}
          options={[
            ['', 'All statuses'],
            ['Pending', 'Pending'],
            ['Approved', 'Approved'],
            ['Rejected', 'Rejected'],
          ]}
        />
      </FilterBar>

      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Requester</th>
                <th>Requested role</th>
                <th>Company</th>
                <th>Requested</th>
                <th>Status</th>
                <th>Decision</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    <small>{r.email}</small>
                  </td>
                  <td>{ROLE_LABEL[r.requestedRole]}</td>
                  <td>{r.companyName ?? <span className="muted">Programme team</span>}</td>
                  <td>{dateLabel(r.createdAt)}</td>
                  <td>
                    <Badge>{r.status}</Badge>
                  </td>
                  <td>
                    {r.status === 'Pending' ? (
                      <span className="muted">Awaiting review</span>
                    ) : (
                      <>
                        {r.decidedByName ?? 'Admin'}
                        {r.decisionNote && <small>{r.decisionNote}</small>}
                      </>
                    )}
                  </td>
                  <td>
                    {r.status === 'Pending' && (
                      <ModalTrigger
                        label="Review →"
                        title={`Review ${ROLE_LABEL[r.requestedRole].toLowerCase()} request`}
                        sub={`${r.name} (${r.email}) requested access to ${r.tenantName ?? 'workspace'}${r.companyName ? ` for ${r.companyName}` : ''}.`}
                      >
                        <DecisionForm action={decideAccessRequest.bind(null, r.id)} options={['Approved', 'Rejected']}>
                          {r.requestedRole === 'REVIEWER' && partners.length > 0 && (
                            <div className="field">
                              <label>Assign partner organisations (when approving)</label>
                              <div
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))',
                                  gap: 8,
                                  padding: '10px 12px',
                                  border: '1px solid var(--line)',
                                  borderRadius: 'var(--radius)',
                                  background: 'var(--surface-alt)',
                                }}
                              >
                                {partners.map((p) => (
                                  <label key={p.id} className="check" style={{ padding: '2px 0', margin: 0, fontSize: 13 }}>
                                    <input type="checkbox" name="partnerIds" value={p.id} />
                                    <span>
                                      {p.name} ({p.code})
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}
                        </DecisionForm>
                      </ModalTrigger>
                    )}
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={7} className="muted">
                    No matching access requests.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
