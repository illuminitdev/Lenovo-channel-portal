import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, FilterBar, Flash, Metric, PageHead } from '@/components/ui';
import { AutoSubmitSelect } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { createUser } from '@/lib/actions';
import { QuickAddReviewerForm, userStatus, type AdminPartner, type AdminUser, type AdminWorkspace } from '../shared';

export const metadata = { title: 'Programme reviewers' };

type Params = { q?: string; status?: string; saved?: string };
const SAVED: Record<string, string> = { created: 'Reviewer account created successfully.', updated: 'Reviewer updated.', deleted: 'Reviewer removed.' };

export default async function AdminReviewersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const status = params.status ?? '';

  const [allUsers, workspaces, partners] = await Promise.all([
    apiGet<AdminUser[]>('/admin/users'),
    apiGet<AdminWorkspace[]>('/admin/workspaces'),
    apiGet<AdminPartner[]>('/admin/partners'),
  ]);
  const reviewers = allUsers.filter((u) => u.role === 'REVIEWER');
  const filtered = reviewers.filter(
    (u) =>
      `${u.name} ${u.email} ${u.tenant?.name ?? ''}`.toLowerCase().includes(q) &&
      (!status || userStatus(u).toLowerCase() === status),
  );

  const activeCount = reviewers.filter((u) => userStatus(u) === 'Active').length;
  const pausedCount = reviewers.filter((u) => !u.active).length;
  const loggedInRecently = reviewers.filter(
    (u) => u.lastLoginAt && new Date(u.lastLoginAt).getTime() > Date.now() - 7 * 86400000,
  ).length;

  return (
    <>
      <PageHead
        role={me.role}
        title="Programme reviewers"
        sub="Manage internal programme reviewers who audit and approve funding allocations, creative assets, and payment claims."
        action={
          <ModalTrigger
            label="＋ Add reviewer"
            title="Add a programme reviewer"
            sub="Provision a reviewer account with access to the review queue and decision tools."
          >
            <QuickAddReviewerForm action={createUser} workspaces={workspaces} partners={partners} />
          </ModalTrigger>
        }
      />

      <div className="metrics">
        <Metric label="Total reviewers" value={reviewers.length} note={`${activeCount} active auditors`} />
        <Metric label="Active reviewers" value={activeCount} note={`${pausedCount} paused`} />
        <Metric label="Active this week" value={loggedInRecently} note="Reviewers signed in within 7 days" />
      </div>

      <Flash message={params.saved ? SAVED[params.saved] : undefined} />

      <FilterBar action="/admin/reviewers">
        <input name="q" aria-label="Search reviewers" placeholder="Search by reviewer name or email" defaultValue={params.q ?? ''} />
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
      </FilterBar>

      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Reviewer</th>
                <th>Role</th>
                <th>Assigned partners</th>
                <th>Last sign-in</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <small>{u.email}</small>
                  </td>
                  <td>Programme reviewer</td>
                  <td>
                    {u.assignedPartners?.length ? (
                      u.assignedPartners.map((p) => p.name).join(', ')
                    ) : (
                      <span className="muted">No partners assigned</span>
                    )}
                  </td>
                  <td>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td>
                    <Badge>{userStatus(u)}</Badge>
                  </td>
                  <td>
                    <Link href={`/admin/users/${u.id}`}>Manage account →</Link>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No reviewers found matching the query.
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
