import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { money } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, FilterBar, Flash, Metric, PageHead } from '@/components/ui';
import { ActionForm, AutoSubmitSelect, Submit } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { createPartner, deletePartner, setPartnerActive } from '@/lib/actions';
import { PartnerForm, type AdminPartner, type AdminWorkspace } from '../shared';

export const metadata = { title: 'Partner organisations' };

type Params = { q?: string; segment?: string; status?: string; saved?: string };
const SAVED: Record<string, string> = { created: 'Organisation created successfully.', updated: 'Organisation updated.', deleted: 'Organisation removed.' };

export default async function AdminPartnersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const segment = params.segment ?? '';
  const status = params.status ?? '';

  const [all, workspaces] = await Promise.all([
    apiGet<AdminPartner[]>('/admin/partners'),
    apiGet<AdminWorkspace[]>('/admin/workspaces'),
  ]);
  const filtered = all.filter(
    (p) =>
      `${p.name} ${p.code} ${p.focus} ${p.owner} ${p.contact}`.toLowerCase().includes(q) &&
      (!segment || p.segment === segment) &&
      (!status || p.status === status),
  );

  const totalBudget = all.reduce((sum, p) => sum + (p.annualBudget ?? 0), 0);
  const activeCount = all.filter((p) => p.status === 'Active').length;

  return (
    <>
      <PageHead
        role={me.role}
        title="Partner organisations"
        sub="Manage channel partner companies, annual MDF budget allocations, solution focuses and assigned team members."
        action={
          <ModalTrigger
            label="＋ Add organisation"
            title="Add a partner organisation"
            sub="Creates the partner organisation, provisions a partner marketer login for the primary contact, and emails their invite."
          >
            <PartnerForm action={createPartner} workspaces={workspaces} inModal />
          </ModalTrigger>
        }
      />

      <div className="metrics" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <Metric label="Total organisations" value={all.length} note={`${activeCount} active ${activeCount === 1 ? 'partner' : 'partners'}`} />
        <Metric label="Active partners" value={activeCount} note={`${all.length - activeCount} invited, suspended or archived`} />
        <Metric label="Allocated annual MDF" value={money(totalBudget)} note="Across all partner organisations" />
      </div>

      <Flash message={params.saved ? SAVED[params.saved] : undefined} />

      <FilterBar action="/admin/partners">
        <input name="q" aria-label="Search organisations" placeholder="Search organisation, code, PAM owner or focus" defaultValue={params.q ?? ''} />
        <AutoSubmitSelect
          name="segment"
          label="Segment"
          value={segment}
          options={[
            ['', 'All segments'],
            ['Strategic', 'Strategic'],
            ['Growth', 'Growth'],
          ]}
        />
        <AutoSubmitSelect
          name="status"
          label="Status"
          value={status}
          options={[
            ['', 'All statuses'],
            ['Active', 'Active'],
            ['Invited', 'Invited'],
            ['Suspended', 'Suspended'],
            ['Archived', 'Archived'],
          ]}
        />
      </FilterBar>

      <section className="panel flush">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Organisation</th>
                <th>Segment</th>
                <th style={{ whiteSpace: 'nowrap' }}>Annual budget</th>
                <th>Users</th>
                <th style={{ whiteSpace: 'nowrap' }}>Primary contact</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <small>
                      {p.code} · {p.focus}
                    </small>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{p.segment}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{money(p.annualBudget)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <strong>{p.userCount ?? 0}</strong>
                    <small>{p.fundingCount ?? 0} funding requests</small>
                  </td>
                  <td>
                    <strong>{p.contact}</strong>
                    <small>{p.email}</small>
                  </td>
                  <td>
                    <Badge>{p.status}</Badge>
                  </td>
                  <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      <ActionForm
                        action={setPartnerActive.bind(null, p.id, p.status === 'Suspended' || p.status === 'Archived')}
                        inline
                      >
                        <Submit small>{p.status === 'Suspended' || p.status === 'Archived' ? 'Activate' : 'Pause'}</Submit>
                      </ActionForm>
                      {Number(p.fundingCount ?? 0) === 0 && (
                        <ActionForm
                          action={deletePartner.bind(null, p.id)}
                          confirm={`Delete "${p.name}" and its users? This cannot be undone.`}
                          inline
                        >
                          <Submit small danger>
                            Delete
                          </Submit>
                        </ActionForm>
                      )}
                      <Link href={`/admin/partners/${p.id}`}>Manage →</Link>
                    </div>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={7} className="muted">
                    No matching partner organisations.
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
