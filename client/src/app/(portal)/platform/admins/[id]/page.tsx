import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { deleteTenantAdmin, resetTenantAdminPassword, updateTenantAdmin } from '@/lib/actions';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, Kv, PageHead } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { TenantAdminForm, type PlatformAdminUser, type PlatformTenant } from '../../shared';

export const metadata = { title: 'Manage tenant admin' };

export default async function ManageTenantAdminPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser('PLATFORM_ADMIN');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const [admin, tenants] = await Promise.all([
    apiGet<PlatformAdminUser>(`/platform/admins/${id}`),
    apiGet<PlatformTenant[]>('/platform/tenants'),
  ]);

  return (
    <>
      <div className="breadcrumb">
        <Link href="/platform/tenants">Tenants &amp; admins</Link>
        {admin.tenant && (
          <>
            {' / '}
            <Link href={`/platform/tenants/${admin.tenant.id}`}>{admin.tenant.name}</Link>
          </>
        )}
        {' / '}
        {admin.name}
      </div>
      <PageHead
        role={me.role}
        title={admin.name}
        sub={`${admin.email} · ${admin.tenant?.name ?? 'Unassigned'}`}
        action={<Badge>{admin.active ? 'Active' : 'Deactivated'}</Badge>}
      />

      <div className="grid">
        <section className="panel">
          <h2>Account details</h2>
          <TenantAdminForm action={updateTenantAdmin.bind(null, admin.id)} admin={admin} tenants={tenants} />
        </section>

        <div>
          <section className="panel">
            <h3>Reset password</h3>
            <ActionForm action={resetTenantAdminPassword.bind(null, admin.id)}>
              <div className="field">
                <label htmlFor="r-password">New password (min. 8 characters)</label>
                <input id="r-password" name="password" type="text" required minLength={8} autoComplete="new-password" />
              </div>
              <Submit secondary>Set password</Submit>
            </ActionForm>
          </section>

          <section className="panel">
            <h3>Activity</h3>
            <Kv k="Last sign-in" v={admin.lastLoginAt ? dateLabel(admin.lastLoginAt) : 'Never'} />
            <Kv k="Created" v={dateLabel(admin.createdAt)} />
          </section>

          <section className="panel danger-zone">
            <h3>Delete tenant admin</h3>
            <p className="muted small">
              The tenant admin loses access immediately. Past actions stay in the audit history. To block sign-in without deleting, untick “Account active” instead.
            </p>
            <ActionForm action={deleteTenantAdmin.bind(null, admin.id)} confirm={`Delete ${admin.email}? This cannot be undone.`}>
              <Submit danger>Delete tenant admin</Submit>
            </ActionForm>
          </section>
        </div>
      </div>
    </>
  );
}
