import { apiGet } from '@/lib/api';
import { dateLabel } from '@/lib/format';
import { decideAccessRequest } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { Badge, FilterBar, Metric, PageHead } from '@/components/ui';
import { AutoSubmitSelect } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { DecisionForm } from '@/components/DecisionForm';
import type { AccessRequest } from '../shared';

export const metadata = { title: 'Access requests' };

type Params = { q?: string; status?: string };

export default async function PlatformRequestsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('PLATFORM_ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const status = params.status ?? '';

  const all = await apiGet<AccessRequest[]>('/platform/requests');
  const filtered = all.filter(
    (r) =>
      `${r.name} ${r.email} ${r.companyName}`.toLowerCase().includes(q) &&
      (!status || r.status === status),
  );

  const pendingCount = all.filter((r) => r.status === 'Pending').length;
  const approvedCount = all.filter((r) => r.status === 'Approved').length;
  const rejectedCount = all.filter((r) => r.status === 'Rejected').length;

  return (
    <>
      <PageHead
        role={me.role}
        title="Access requests"
        sub="Review workspace signup requests. Approving a request creates or links the company workspace and activates the tenant admin."
      />

      <div className="metrics">
        <Metric label="Pending" value={pendingCount} note="Waiting for platform admin decision" />
        <Metric label="Approved" value={approvedCount} note="Tenant admin accounts provisioned" />
        <Metric label="Rejected" value={rejectedCount} note="Declined requests" />
      </div>

      <FilterBar action="/platform/requests">
        <input name="q" aria-label="Search requests" placeholder="Search name, email or company" defaultValue={params.q ?? ''} />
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
                  <td>
                    <strong>{r.companyName}</strong>
                    {r.tenantName && r.tenantName !== r.companyName && <small>Linked: {r.tenantName}</small>}
                  </td>
                  <td>{dateLabel(r.createdAt)}</td>
                  <td>
                    <Badge>{r.status}</Badge>
                  </td>
                  <td>
                    {r.status === 'Pending' ? (
                      <span className="muted">Awaiting review</span>
                    ) : (
                      <>
                        {r.decidedByName ?? 'Platform admin'}
                        {r.decisionNote && <small>{r.decisionNote}</small>}
                      </>
                    )}
                  </td>
                  <td>
                    {r.status === 'Pending' && (
                      <ModalTrigger
                        label="Review →"
                        title={`Review request: ${r.companyName}`}
                        sub={`${r.name} (${r.email}) requested Tenant admin access for ${r.companyName}.`}
                      >
                        <DecisionForm action={decideAccessRequest.bind(null, r.id)} options={['Approved', 'Rejected']} />
                      </ModalTrigger>
                    )}
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={6} className="muted">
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
