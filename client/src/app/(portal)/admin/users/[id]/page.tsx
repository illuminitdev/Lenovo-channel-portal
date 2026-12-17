import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { clearPortalRecords, deleteUser, resendInvite, resetPassword, setUserActive, updateUser } from '@/lib/actions';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, Kv, PageHead } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { ROLE_LABELS, UserForm, userStatus, type AdminPartner, type AdminUser, type AdminWorkspace } from '../../shared';

export const metadata = { title: 'Manage user' };

export default async function ManageUserPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser('ADMIN');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [user, partners, workspaces, allUsers] = await Promise.all([
    apiGet<AdminUser>(`/admin/users/${id}`),
    apiGet<AdminPartner[]>('/admin/partners'),
    apiGet<AdminWorkspace[]>('/admin/workspaces'),
    me.role === 'SUPER_ADMIN' ? apiGet<AdminUser[]>('/admin/users') : Promise.resolve([]),
  ]);
  const isSelf = user.id === me.id;
  const canManageAdmins = me.role === 'SUPER_ADMIN';
  const canManageTarget = user.role !== 'SUPER_ADMIN' && (user.role !== 'ADMIN' || canManageAdmins || isSelf);
  const managedUsers =
    canManageAdmins && user.role === 'ADMIN'
      ? allUsers.filter((u) => u.role === 'PARTNER' || u.role === 'REVIEWER')
      : [];

  return (
    <>
      <div className="breadcrumb">
        <Link href="/admin/users">Users</Link> / {user.name}
      </div>
      <PageHead
        role={me.role}
        title={user.name}
        sub={`${user.email} · ${ROLE_LABELS[user.role]}${isSelf ? ' · you' : ''}`}
        action={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Badge>{userStatus(user)}</Badge>
            {!isSelf && canManageTarget && (
              <ActionForm action={setUserActive.bind(null, user.id, !user.active)} inline>
                <Submit secondary>{user.active ? 'Pause' : 'Activate'}</Submit>
              </ActionForm>
            )}
            {canManageAdmins && user.role === 'ADMIN' && (
              <ActionForm
                action={clearPortalRecords.bind(null, user.id)}
                confirm={`Clear all partner, reviewer, organisation, funding, campaign, claim, and activity records for ${user.name}? Admin accounts and settings will be kept. This cannot be undone.`}
                inline
              >
                <Submit secondary>Clear records</Submit>
              </ActionForm>
            )}
            {!isSelf && canManageTarget && (
              <ActionForm action={deleteUser.bind(null, user.id)} confirm={`Delete ${user.email}? This cannot be undone.`} inline>
                <Submit danger>Delete</Submit>
              </ActionForm>
            )}
          </div>
        }
      />
      <div className="grid">
        <section className="panel">
          <h2>Account details</h2>
          <UserForm action={updateUser.bind(null, user.id, isSelf)} user={user} partners={partners} workspaces={workspaces} isSelf={isSelf} canManageAdmins={canManageAdmins} />
        </section>
        <div>
          {userStatus(user) === 'Invited' && (
            <section className="panel">
              <h3>Login invite</h3>
              <p className="muted small">Generate a fresh temporary password and email a login invite to {user.email}.</p>
              <ActionForm action={resendInvite.bind(null, user.id)}>
                <Submit>Send invite email →</Submit>
              </ActionForm>
            </section>
          )}
          <section className="panel">
            <h3>Reset password</h3>
            <ActionForm action={resetPassword.bind(null, user.id)}>
              <div className="field">
                <label htmlFor="r-password">New password (min. 8 characters)</label>
                <input id="r-password" name="password" type="text" required minLength={8} autoComplete="new-password" />
              </div>
              <Submit secondary>Set password</Submit>
            </ActionForm>
          </section>
          <section className="panel">
            <h3>Activity</h3>
            <Kv k="Last sign-in" v={user.lastLoginAt ? dateLabel(user.lastLoginAt) : 'Never'} />
            <Kv k="Created" v={dateLabel(user.createdAt)} />
          </section>
        </div>
      </div>
      {canManageAdmins && user.role === 'ADMIN' && (
        <section className="panel flush" style={{ marginTop: 18 }}>
          <div className="panelhead">
            <div>
              <h2>Users under {user.name}</h2>
              <p className="muted small">Partner marketers and programme reviewers in this portal.</p>
            </div>
            <span className="count">{managedUsers.length}</span>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Organisation</th>
                  <th>Last sign-in</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {managedUsers.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                      <small>{u.email}</small>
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
                        <span className="muted">Programme team</span>
                      )}
                    </td>
                    <td>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                    <td>
                      <Badge>{userStatus(u)}</Badge>
                    </td>
                  </tr>
                ))}
                {!managedUsers.length && (
                  <tr>
                    <td colSpan={5} className="muted">
                      No partner or reviewer users yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {canManageAdmins && user.role === 'ADMIN' && (
        <section className="panel flush" style={{ marginTop: 18 }}>
          <div className="panelhead">
            <div>
              <h2>Partner organisations</h2>
              <p className="muted small">Organisations in this portal.</p>
            </div>
            <span className="count">{partners.length}</span>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Organisation</th>
                  <th>Focus</th>
                  <th>Segment</th>
                  <th>Users</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {partners.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      <small>{p.code}</small>
                    </td>
                    <td>{p.focus}</td>
                    <td>{p.segment}</td>
                    <td>{p.userCount ?? 0}</td>
                    <td>
                      <Badge>{p.status}</Badge>
                    </td>
                  </tr>
                ))}
                {!partners.length && (
                  <tr>
                    <td colSpan={5} className="muted">
                      No partner organisations yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
