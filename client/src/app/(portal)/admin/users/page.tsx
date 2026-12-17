import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { dateLabel, money } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { ModalTrigger } from '@/components/Modal';
import { Badge, FilterBar, Flash, PageHead } from '@/components/ui';
import { createPartner, createUser, deleteUser, setUserActive } from '@/lib/actions';
import { ActionForm, AutoSubmitSelect, Submit } from '@/components/forms';
import { PartnerForm, ROLE_LABELS, UserForm, userStatus, type AdminPartner, type AdminUser, type AdminWorkspace } from '../shared';

export const metadata = { title: 'Users' };

type Params = { tab?: string; q?: string; role?: string; status?: string; saved?: string };
const SAVED: Record<string, string> = { created: 'Saved: created.', updated: 'Saved: changes stored.', deleted: 'User deleted.' };

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('ADMIN');
  const params = await searchParams;
  const tab = params.tab === 'partners' ? 'partners' : 'users';
  const q = (params.q ?? '').toLowerCase();

  const isSuperAdmin = me.role === 'SUPER_ADMIN';

  return (
    <>
      <PageHead
        role={me.role}
        title={isSuperAdmin ? 'Customer admins' : 'Users'}
        sub={
          isSuperAdmin
            ? 'Create, edit, reset passwords, or pause Lenovo admin accounts.'
            : 'Create and manage partner, reviewer and admin accounts, and the partner organisations they belong to.'
        }
      />
      <Flash message={params.saved ? SAVED[params.saved] : undefined} />
      {tab === 'users' || isSuperAdmin ? (
        <UsersTab meId={me.id} canManageAdmins={isSuperAdmin} q={q} params={params} />
      ) : (
        <PartnersTab q={q} params={params} />
      )}
    </>
  );
}

async function UsersTab({ meId, canManageAdmins, q, params }: { meId: number; canManageAdmins: boolean; q: string; params: Params }) {
  const [all, partners, workspaces] = await Promise.all([
    apiGet<AdminUser[]>('/admin/users'),
    apiGet<AdminPartner[]>('/admin/partners'),
    apiGet<AdminWorkspace[]>('/admin/workspaces'),
  ]);
  const role = params.role ?? '';
  const status = params.status ?? '';
  // Your own admin account is shown under Profile, not in this list.
  const rows = all.filter(
    (u) =>
      u.id !== meId &&
      u.role !== 'SUPER_ADMIN' &&
      (!canManageAdmins || u.role === 'ADMIN') &&
      `${u.name} ${u.email} ${u.partner?.name ?? ''} ${u.tenant?.name ?? ''}`.toLowerCase().includes(q) &&
      (canManageAdmins || !role || u.role === role) &&
      (!status || userStatus(u).toLowerCase() === status),
  );
  return (
    <>
      <FilterBar action="/admin/users">
        <input
          name="q"
          aria-label="Search users"
          placeholder={canManageAdmins ? 'Search admin name or email' : 'Search name, email, workspace or organisation'}
          defaultValue={params.q ?? ''}
        />
        {!canManageAdmins && (
          <AutoSubmitSelect
            name="role"
            label="Role"
            value={role}
            options={[
              ['', 'All roles'],
              ['PARTNER', ROLE_LABELS.PARTNER],
              ['REVIEWER', ROLE_LABELS.REVIEWER],
              ['ADMIN', ROLE_LABELS.ADMIN],
            ]}
          />
        )}
        <AutoSubmitSelect
          name="status"
          label="Status"
          value={status}
          options={[
            ['', 'All statuses'],
            ['invited', 'Invited'],
            ['active', 'Active'],
            ['paused', 'Paused'],
          ]}
        />
        <ModalTrigger
          label={canManageAdmins ? '＋ Add admin' : '＋ Add user'}
          title={canManageAdmins ? 'Add customer admin' : 'Add a user'}
          sub={
            canManageAdmins
              ? 'Create a Lenovo admin account. Leave temporary password blank to auto-generate and email a login invite.'
              : 'Create a user account. Leave temporary password blank to auto-generate and email an invite.'
          }
        >
          <UserForm action={createUser} partners={partners} workspaces={workspaces} inModal canManageAdmins={canManageAdmins} />
        </ModalTrigger>
      </FilterBar>
      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Organisation</th>
                <th>Last sign-in</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <small>
                      {u.email}
                    </small>
                  </td>
                  <td>{ROLE_LABELS[u.role]}</td>
                  <td>
                    {u.partner ? (
                      u.partner.name
                    ) : u.role === 'REVIEWER' ? (
                      u.assignedPartners?.length ? (
                        u.assignedPartners.map((p) => p.name).join(', ')
                      ) : (
                        <span className="muted">No partners assigned</span>
                      )
                    ) : (
                      <span className="muted">{u.role === 'PARTNER' ? 'None' : 'Programme team'}</span>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td>
                    <Badge>{userStatus(u)}</Badge>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      {u.role !== 'SUPER_ADMIN' && (u.role !== 'ADMIN' || canManageAdmins) && (
                        <>
                          <ActionForm action={setUserActive.bind(null, u.id, !u.active)} inline>
                            <Submit small>{u.active ? 'Pause' : 'Activate'}</Submit>
                          </ActionForm>
                          <ActionForm
                            action={deleteUser.bind(null, u.id)}
                            confirm={`Delete ${u.email}? This cannot be undone.`}
                            inline
                          >
                            <Submit small danger>
                              Delete
                            </Submit>
                          </ActionForm>
                        </>
                      )}
                      <Link href={`/admin/users/${u.id}`}>Manage →</Link>
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No matching users.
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

async function PartnersTab({ q, params }: { q: string; params: Params }) {
  const [all, workspaces] = await Promise.all([apiGet<AdminPartner[]>('/admin/partners'), apiGet<AdminWorkspace[]>('/admin/workspaces')]);
  const rows = all.filter((p) => `${p.name} ${p.code} ${p.focus} ${p.tenantName ?? ''}`.toLowerCase().includes(q));
  return (
    <>
      <FilterBar action="/admin/users">
        <input type="hidden" name="tab" value="partners" />
        <input name="q" aria-label="Search organisations" placeholder="Search organisation, code or focus" defaultValue={params.q ?? ''} />
        <ModalTrigger
          label="＋ Add organisation"
          title="Add a partner organisation"
          sub="New organisations get the default annual budget from Settings unless you set one."
        >
          <PartnerForm action={createPartner} workspaces={workspaces} inModal />
        </ModalTrigger>
      </FilterBar>
      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Organisation</th>
                <th>Segment</th>
                <th>Annual budget</th>
                <th>Users</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <small>
                      {p.code} · {p.focus}
                    </small>
                  </td>
                  <td>{p.segment}</td>
                  <td>{money(p.annualBudget)}</td>
                  <td>
                    {p.userCount}
                    <small>{p.fundingCount} funding requests</small>
                  </td>
                  <td>
                    <Badge>{p.status}</Badge>
                  </td>
                  <td>
                    <Link href={`/admin/partners/${p.id}`}>Edit →</Link>
                  </td>
                </tr>
              ))}
                {!rows.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No matching organisations.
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
