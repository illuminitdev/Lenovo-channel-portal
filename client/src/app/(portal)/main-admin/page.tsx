import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { createMainAdmin, deleteMainAdmin, setMainAdminActive } from '@/lib/actions';
import { Badge, FilterBar, Flash, PageHead } from '@/components/ui';
import { ActionForm, AutoSubmitSelect, Submit } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { ROLE_LABELS, userStatus, type AdminUser } from '../admin/shared';
import { CustomerAdminForm } from './CustomerAdminForm';

export const metadata = { title: 'Admins' };

type Params = { q?: string; status?: string; saved?: string };
const SAVED: Record<string, string> = { created: 'Admin created.', updated: 'Changes saved.', deleted: 'Admin deleted.' };

export default async function MainAdminPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('SUPER_ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const status = params.status ?? '';

  const all = await apiGet<AdminUser[]>('/main-admin/admins');
  const rows = all.filter(
    (u) =>
      `${u.name} ${u.email}`.toLowerCase().includes(q) &&
      (!status || userStatus(u).toLowerCase() === status),
  );

  return (
    <>
      <PageHead role={me.role} title="Admins" sub="Create, edit, reset passwords, or pause admin accounts." />
      <Flash message={params.saved ? SAVED[params.saved] : undefined} />
      <FilterBar action="/main-admin">
        <input name="q" aria-label="Search admins" placeholder="Search admin name or email" defaultValue={params.q ?? ''} />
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
          label="＋ Add admin"
          title="Add admin"
          sub="Create an admin account. Leave temporary password blank to auto-generate and email a login invite."
        >
          <CustomerAdminForm action={createMainAdmin} inModal />
        </ModalTrigger>
      </FilterBar>
      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Company</th>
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
                    <small>{u.email}</small>
                  </td>
                  <td>{ROLE_LABELS[u.role]}</td>
                  <td>{u.tenant?.name ?? <span className="muted">Programme team</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td>
                    <Badge>{userStatus(u)}</Badge>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      <ActionForm action={setMainAdminActive.bind(null, u.id, !u.active)} inline>
                        <Submit small>{u.active ? 'Pause' : 'Activate'}</Submit>
                      </ActionForm>
                      <ActionForm action={deleteMainAdmin.bind(null, u.id)} confirm={`Delete ${u.email}? This cannot be undone.`} inline>
                        <Submit small danger>
                          Delete
                        </Submit>
                      </ActionForm>
                      <Link href={`/main-admin/${u.id}`}>Manage →</Link>
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No matching admins.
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
