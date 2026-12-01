import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { createTenantAdmin, updateTenant } from '@/lib/actions';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, Flash, Kv, PageHead } from '@/components/ui';
import { ModalTrigger } from '@/components/Modal';
import { QuickAddTenantAdminForm, TenantForm, type PlatformTenant } from '../../shared';

export const metadata = { title: 'Manage tenant' };

const USER_ROLE_LABEL: Record<'PARTNER' | 'REVIEWER', string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
};

export default async function ManageTenantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const me = await requireUser('PLATFORM_ADMIN');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const [tenant, query] = await Promise.all([apiGet<PlatformTenant>(`/platform/tenants/${id}`), searchParams]);
  const admins = tenant.admins ?? [];
  const users = tenant.users ?? [];

  return (
    <>
      <div className="breadcrumb">
        <Link href="/platform/tenants">Tenants &amp; admins</Link> / {tenant.name}
      </div>
      <PageHead
        role={me.role}
        title={tenant.name}
        sub={`Workspace slug: ${tenant.slug}`}
        action={<Badge>{tenant.status}</Badge>}
      />

      <Flash
        message={
          query.saved === 'updated'
            ? 'Tenant workspace updated.'
            : query.saved === 'admin_updated'
              ? 'Tenant admin updated.'
              : undefined
        }
      />

      <div className="grid even">
        <section className="panel">
          <h2>Workspace details</h2>
          <p className="muted small">Suspending a workspace blocks sign-in for all users belonging to this company.</p>
          <TenantForm action={updateTenant.bind(null, tenant.id)} tenant={tenant} />
        </section>

        <section className="panel">
          <h3>Workspace summary</h3>
          <Kv k="Tenant admins" v={admins.length} />
          <Kv k="Partner organisations" v={tenant.partnerCount ?? 0} />
          <Kv k="Total user accounts" v={tenant.userCount ?? 0} />
          <Kv k="Funding requests" v={tenant.fundingCount ?? 0} />
          <Kv k="Created" v={dateLabel(tenant.createdAt)} />
        </section>
      </div>

      <section className="panel">
        <div className="panelhead">
          <h3>Tenant admin</h3>
          {admins.length === 0 && (
            <ModalTrigger
              label="＋ Add tenant admin"
              title={`Add tenant admin for ${tenant.name}`}
              sub={`Provision a tenant admin account for ${tenant.name}.`}
            >
              <QuickAddTenantAdminForm tenantId={tenant.id} action={createTenantAdmin} />
            </ModalTrigger>
          )}
        </div>
        {admins.length > 0 ? (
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
                {admins.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.name}</strong>
                      <small>{a.email}</small>
                    </td>
                    <td>{a.lastLoginAt ? dateLabel(a.lastLoginAt) : <span className="muted">Never</span>}</td>
                    <td>
                      <Badge>{a.active ? 'Active' : 'Deactivated'}</Badge>
                    </td>
                    <td>
                      <Link href={`/platform/admins/${a.id}`}>Manage →</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted small">No tenant admin assigned yet.</p>
        )}
      </section>

      <section className="panel flush">
        <div className="panelhead">
          <h3>User accounts under {tenant.name}</h3>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Partner organisation</th>
                <th>Last sign-in</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <small>{u.email}</small>
                  </td>
                  <td>{USER_ROLE_LABEL[u.role]}</td>
                  <td>
                    {u.partnerName ? (
                      <>
                        {u.partnerName}
                        {u.partnerCode && <small>{u.partnerCode}</small>}
                      </>
                    ) : (
                      <span className="muted">Programme team</span>
                    )}
                  </td>
                  <td>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td>
                    <Badge>{u.active ? 'Active' : 'Deactivated'}</Badge>
                  </td>
                </tr>
              ))}
              {!users.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    No reviewer or partner user accounts in this workspace yet.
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
