import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { requireUser } from '@/lib/session';
import { Kv, Metric, PageHead } from '@/components/ui';

export const metadata = { title: 'Platform overview' };

interface PlatformOverviewData {
  tenants: { total: number; active: number; suspended: number };
  admins: { total: number; active: number; inactive: number };
  requests: { pending: number; approved: number; rejected: number };
  partners: number;
  users: number;
}

export default async function PlatformOverviewPage() {
  const user = await requireUser('PLATFORM_ADMIN');
  const d = await apiGet<PlatformOverviewData>('/platform/overview');

  return (
    <>
      <PageHead
        role={user.role}
        title="Platform overview"
        sub="Manage company workspaces, tenant admins and incoming access requests."
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link className="btn secondary" href="/platform/requests">
              Access requests ({d.requests.pending}) →
            </Link>
            <Link className="btn" href="/platform/tenants">
              Tenants →
            </Link>
          </div>
        }
      />

      <div className="metrics">
        <Metric href="/platform/requests" label="Pending requests" value={d.requests.pending} note={`${d.requests.approved} approved · ${d.requests.rejected} rejected`} />
        <Metric href="/platform/tenants" label="Company workspaces" value={d.tenants.total} note={`${d.tenants.active} active · ${d.tenants.suspended} suspended`} />
        <Metric label="Total users" value={d.users} note={`Across ${d.partners} partner organisations`} />
      </div>

      <div className="grid">
        <section className="panel">
          <h3>Access requests</h3>
          <Kv k="Pending review" v={d.requests.pending} />
          <Kv k="Approved" v={d.requests.approved} />
          <Kv k="Rejected" v={d.requests.rejected} />
          <div style={{ marginTop: '14px' }}>
            <Link className="btn secondary" href="/platform/requests">
              Review requests →
            </Link>
          </div>
        </section>
        <section className="panel">
          <h3>Tenants &amp; admins</h3>
          <p className="muted small">Manage company workspaces, their tenant admins, and view user accounts under each tenant.</p>
          <Link className="btn secondary" href="/platform/tenants">
            Open tenants →
          </Link>
        </section>
      </div>
    </>
  );
}
