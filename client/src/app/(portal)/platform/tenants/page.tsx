import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { createTenant, createTenantAdmin } from '@/lib/actions';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, FilterBar, Flash, Metric, PageHead } from '@/components/ui';
import { AutoSubmitSelect } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { TenantAdminForm, TenantForm, type PlatformTenant } from '../shared';

export const metadata = { title: 'Tenants & admins' };

type Params = { q?: string; status?: string; saved?: string };
const SAVED: Record<string, string> = {
  created: 'Tenant workspace created.',
  updated: 'Tenant workspace updated.',
  admin_created: 'Tenant admin created.',
  admin_updated: 'Tenant admin updated.',
  admin_deleted: 'Tenant admin deleted.',
};

export default async function PlatformTenantsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('PLATFORM_ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const status = params.status ?? '';

  const all = await apiGet<PlatformTenant[]>('/platform/tenants');
  const filtered = all.filter((t) => {
    const adminText = (t.admins ?? []).map((a) => `${a.name} ${a.email}`).join(' ');
    return `${t.name} ${t.slug} ${adminText}`.toLowerCase().includes(q) && (!status || t.status === status);
  });
  const activeCount = all.filter((t) => t.status === 'Active').length;
  const totalUsers = all.reduce((sum, t) => sum + (t.userCount ?? 0), 0);
  const tenantsWithoutAdmin = all.filter((t) => (t.adminCount ?? 0) === 0);

  return (
    <>
      <PageHead
        role={me.role}
        title="Tenants & admins"
        sub="Company workspaces, their tenant admins, and user accounts. Click Manage to inspect all users under a tenant."
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {tenantsWithoutAdmin.length > 0 && (
              <ModalTrigger
                label="＋ Add tenant admin"
                title="Add a tenant admin"
                sub="Provision a tenant administrator for a workspace that does not have one yet."
                className="btn secondary"
              >
                <TenantAdminForm action={createTenantAdmin} tenants={tenantsWithoutAdmin} inModal />
              </ModalTrigger>
            )}
            <ModalTrigger label="＋ Add tenant" title="Add a company workspace" sub="Create a new isolated tenant workspace.">
              <TenantForm action={createTenant} inModal />
            </ModalTrigger>
          </div>
        }
      />

      <div className="metrics">
        <Metric label="Company workspaces" value={all.length} note={`${activeCount} active · ${all.length - activeCount} suspended`} />
        <Metric label="Total user accounts" value={totalUsers} note="Admins, reviewers and partners" />
        {tenantsWithoutAdmin.length > 0 && (
          <Metric label="Unassigned workspaces" value={tenantsWithoutAdmin.length} note="Workspaces without a tenant admin" />
        )}
      </div>

      <Flash message={params.saved ? SAVED[params.saved] : undefined} />

      <FilterBar action="/platform/tenants">
        <input name="q" aria-label="Search tenants or admins" placeholder="Search company, slug, or tenant admin" defaultValue={params.q ?? ''} />
        <AutoSubmitSelect
          name="status"
          label="Status"
          value={status}
          options={[
            ['', 'All statuses'],
            ['Active', 'Active'],
            ['Suspended', 'Suspended'],
          ]}
        />
      </FilterBar>

      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Company</th>
                <th>Tenant admin</th>
                <th>User accounts</th>
                <th>Created</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const admins = t.admins ?? [];
                return (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.name}</strong>
                      <small>{t.slug}</small>
                    </td>
                    <td>
                      {admins.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {admins.map((a) => (
                            <div key={a.id}>
                              <Link href={`/platform/admins/${a.id}`}>
                                <strong>{a.name}</strong>
                              </Link>
                              <small>{a.email}{!a.active ? ' · Deactivated' : ''}</small>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">None assigned</span>
                      )}
                    </td>
                    <td>
                      <strong>{t.userCount ?? 0}</strong>
                      <small>{t.partnerCount ?? 0} partner orgs</small>
                    </td>
                    <td>{dateLabel(t.createdAt)}</td>
                    <td>
                      <Badge>{t.status}</Badge>
                    </td>
                    <td>
                      <Link href={`/platform/tenants/${t.id}`}>Manage →</Link>
                    </td>
                  </tr>
                );
              })}
              {!filtered.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No matching tenants.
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
