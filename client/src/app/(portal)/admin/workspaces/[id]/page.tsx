import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { updateWorkspace } from '@/lib/actions';
import { dateLabel, money } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, Flash, Kv, PageHead } from '@/components/ui';
import { ROLE_LABELS, WorkspaceForm, type AdminWorkspace } from '../../shared';

export const metadata = { title: 'Manage workspace' };

export default async function ManageWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const me = await requireUser('ADMIN');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const [ws, query] = await Promise.all([apiGet<AdminWorkspace>(`/admin/workspaces/${id}`), searchParams]);
  const partners = ws.partners ?? [];
  const users = ws.users ?? [];

  return (
    <>
      <div className="breadcrumb">
        <Link href="/admin/workspaces">Workspaces</Link> / {ws.name}
      </div>
      <PageHead role={me.role} title={ws.name} sub={`Slug: ${ws.slug}`} action={<Badge>{ws.status}</Badge>} />

      <Flash message={query.saved === 'updated' ? 'Workspace updated.' : undefined} />

      <div className="grid even">
        <section className="panel">
          <h2>Workspace details</h2>
          <p className="muted small">Suspending a workspace blocks sign-in for all partners and reviewers in it.</p>
          <WorkspaceForm action={updateWorkspace.bind(null, ws.id)} workspace={ws} />
        </section>

        <section className="panel">
          <h3>Workspace summary</h3>
          <Kv k="Partner organisations" v={partners.length} />
          <Kv k="User accounts" v={users.length} />
          <Kv k="Funding requests" v={ws.fundingCount ?? 0} />
          <Kv k="Created" v={dateLabel(ws.createdAt)} />
          <div style={{ marginTop: '14px' }}>
            <Link className="btn secondary" href={`/admin/settings?tenantId=${ws.id}`}>
              Programme settings →
            </Link>
          </div>
        </section>
      </div>

      <section className="panel flush">
        <div className="panelhead">
          <h3>Partner organisations in {ws.name}</h3>
        </div>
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
              {partners.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <small>
                      {p.code} · {p.focus}
                    </small>
                  </td>
                  <td>{p.segment}</td>
                  <td>{money(p.annualBudget)}</td>
                  <td>{p.userCount ?? 0}</td>
                  <td>
                    <Badge>{p.status}</Badge>
                  </td>
                  <td>
                    <Link href={`/admin/partners/${p.id}`}>Manage →</Link>
                  </td>
                </tr>
              ))}
              {!partners.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No partner organisations in this workspace yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel flush">
        <div className="panelhead">
          <h3>User accounts in {ws.name}</h3>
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
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <small>{u.email}</small>
                  </td>
                  <td>{ROLE_LABELS[u.role]}</td>
                  <td>{u.partnerName ?? <span className="muted">Programme team</span>}</td>
                  <td>{u.lastLoginAt ? dateLabel(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td>
                    <Badge>{u.active ? 'Active' : 'Deactivated'}</Badge>
                  </td>
                  <td>
                    <Link href={`/admin/users/${u.id}`}>Manage →</Link>
                  </td>
                </tr>
              ))}
              {!users.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No users in this workspace yet.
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
