import Link from 'next/link';
import { redirect } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { money } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Kv, Metric, PageHead } from '@/components/ui';

export const metadata = { title: 'Admin overview' };

interface AdminOverviewData {
  workspaces: { total: number; active: number; suspended: number };
  pendingRequests: number;
  users: { total: number; active: number; inactive: number; byRole: Record<string, number>; activeThisWeek: number };
  partners: { total: number; active: number; invited: number };
  funding: { total: number; submitted: number; approvedAmount: number };
  claims: { submitted: number; approvedAmount: number; paidAmount: number };
  recent: { id: number; by: string; entity: string; action: string; note: string | null; tenantName: string | null; createdAt: string }[];
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
}

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireUser('ADMIN');
  if (user.role === 'SUPER_ADMIN') redirect('/admin/users');
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const d = await apiGet<AdminOverviewData>(`/admin/overview?page=${page}`);

  return (
    <>
      <PageHead
        role={user.role}
        title="Overview"
        sub="Accounts, partner organisations and activity across the whole platform."
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <Link className="btn secondary" href="/admin/partners/new">
              ＋ Add organisation
            </Link>
            <Link className="btn" href="/admin/users/new">
              ＋ Add user
            </Link>
          </div>
        }
      />
      <div className="metrics">
        <Metric href="/admin/users" label="Total users" value={d.users.total} note={`${d.users.active} active · ${d.users.inactive} paused`} />
        <Metric href="/admin/partners" label="Partner organisations" value={d.partners.total} note={`${d.partners.active} active · ${d.partners.invited} invited or suspended`} />
        <Metric href="/admin/reviewers" label="Programme reviewers" value={d.users.byRole.REVIEWER ?? 0} note="Auditors with review permissions" />
        <Metric label="Funding approved" value={money(d.funding.approvedAmount)} note={`${d.funding.total} requests · ${d.funding.submitted} in review`} />
      </div>
      <div className="grid">
        <section id="recent-activity" className="panel flush" style={{ scrollMarginTop: 76 }}>
          <div className="panelhead">
            <h2>Recent activity</h2>
            <span className="muted small">
              Audit log · {d.pagination ? `Showing ${(page - 1) * 10 + 1}–${Math.min(page * 10, d.pagination.total)} of ${d.pagination.total}` : '10 per page'}
            </span>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>By</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {d.recent.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.action}
                      <small>
                        {r.entity}
                        {r.note ? ` · ${r.note}` : ''}
                      </small>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{r.by}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{new Date(r.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  </tr>
                ))}
                {!d.recent.length && (
                  <tr>
                    <td colSpan={3} className="muted">
                      No activity yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {d.pagination && d.pagination.totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', borderTop: '1px solid var(--line)' }}>
              <span className="muted small">
                Page {d.pagination.page} of {d.pagination.totalPages}
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                {d.pagination.page > 1 ? (
                  <Link className="btn secondary" style={{ padding: '5px 14px', fontSize: '12px' }} href={`/admin?page=${d.pagination.page - 1}#recent-activity`}>
                    ← Previous
                  </Link>
                ) : (
                  <button className="btn secondary" style={{ padding: '5px 14px', fontSize: '12px', opacity: 0.5, cursor: 'not-allowed' }} disabled>
                    ← Previous
                  </button>
                )}
                {d.pagination.page < d.pagination.totalPages ? (
                  <Link className="btn secondary" style={{ padding: '5px 14px', fontSize: '12px' }} href={`/admin?page=${d.pagination.page + 1}#recent-activity`}>
                    Next →
                  </Link>
                ) : (
                  <button className="btn secondary" style={{ padding: '5px 14px', fontSize: '12px', opacity: 0.5, cursor: 'not-allowed' }} disabled>
                    Next →
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
        <div>
          <section className="panel">
            <h3>Accounts by role</h3>
            <Kv k="Partner users" v={d.users.byRole.PARTNER ?? 0} />
            <Kv k="Programme reviewers" v={d.users.byRole.REVIEWER ?? 0} />
            <Kv k="Signed in this week" v={d.users.activeThisWeek} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', marginTop: '14px' }}>
              <Link className="btn secondary" style={{ justifyContent: 'center', padding: '8px 10px', whiteSpace: 'nowrap' }} href="/admin/partners">
                Partners →
              </Link>
              <Link className="btn secondary" style={{ justifyContent: 'center', padding: '8px 10px', whiteSpace: 'nowrap' }} href="/admin/reviewers">
                Reviewers →
              </Link>
              <Link className="btn secondary" style={{ justifyContent: 'center', padding: '8px 10px', whiteSpace: 'nowrap' }} href="/admin/users">
                All users →
              </Link>
            </div>
          </section>
          <section className="panel">
            <h3>Programme settings</h3>
            <p className="muted small">Funding limits, contribution share, default budgets and reward points per workspace.</p>
            <Link className="btn secondary" href="/admin/settings">
              Open settings →
            </Link>
          </section>
        </div>
      </div>
    </>
  );
}
