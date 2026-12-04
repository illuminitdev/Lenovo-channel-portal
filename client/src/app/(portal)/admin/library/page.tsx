import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { createKit } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { Badge, FilterBar, Flash, Metric, PageHead } from '@/components/ui';
import { AutoSubmitSelect } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { KitForm, type AdminKit } from '../shared';

export const metadata = { title: 'Campaign library' };

type Params = { q?: string; type?: string; status?: string; saved?: string };
const SAVED: Record<string, string> = { created: 'Campaign kit created.', updated: 'Campaign kit updated.', deleted: 'Campaign kit deleted.' };

export default async function AdminLibraryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireUser('ADMIN');
  const params = await searchParams;
  const q = (params.q ?? '').toLowerCase();
  const type = params.type ?? '';
  const status = params.status ?? '';

  const all = await apiGet<AdminKit[]>('/admin/kits');
  const filtered = all.filter(
    (k) =>
      `${k.title} ${k.description} ${k.type} ${k.code}`.toLowerCase().includes(q) &&
      (!type || k.type === type) &&
      (!status || (status === 'archived' ? !!k.archived : !k.archived)),
  );
  const totalFunding = all.reduce((sum, k) => sum + (k.fundingCount ?? 0), 0);
  const totalCustomisations = all.reduce((sum, k) => sum + (k.customisationCount ?? 0), 0);
  const totalExports = all.reduce((sum, k) => sum + (k.exportCount ?? 0), 0);

  return (
    <>
      <PageHead
        role={me.role}
        title="Campaign library"
        sub="Create and manage approved campaign kits available to partners and reviewers."
        action={
          <ModalTrigger label="＋ Add campaign kit" title="Add a campaign kit" sub="Publish a new campaign kit to the partner Campaign library.">
            <KitForm action={createKit} inModal />
          </ModalTrigger>
        }
      />

      <div className="metrics">
        <Metric label="Total kits" value={all.length} note="Available in partner library" />
        <Metric label="Partner customisations" value={totalCustomisations} note="Saved by partner organisations" />
        <Metric label="Kit downloads & exports" value={totalExports} note="Master files & co-branded PDFs" />
        <Metric label="Linked funding requests" value={totalFunding} note="Campaigns using these kits" />
      </div>

      <Flash message={params.saved ? SAVED[params.saved] : undefined} />

      <FilterBar action="/admin/library">
        <input name="q" aria-label="Search kits" placeholder="Search title, solution or description" defaultValue={params.q ?? ''} />
        <AutoSubmitSelect
          name="type"
          label="Solution"
          value={type}
          options={[['', 'All solutions'], ...[...new Set(all.map((k) => k.type))].map((t): [string, string] => [t, t])]}
        />
        <AutoSubmitSelect
          name="status"
          label="Status"
          value={status}
          options={[
            ['', 'All statuses'],
            ['active', 'Active'],
            ['archived', 'Archived'],
          ]}
        />
      </FilterBar>

      <div className="cards">
        {filtered.map((kit) => (
          <article className="card" key={kit.id}>
            <div className="cardtop">
              <span>{kit.type.toUpperCase()}</span>
              <b>{kit.code}</b>
            </div>
            <div className="cardbody">
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <span className="badge">Campaign kit</span>
                {kit.archived && <Badge>Archived</Badge>}
                {(kit.fundingCount ?? 0) > 0 && <Badge>In use</Badge>}
              </div>
              <h3>{kit.title}</h3>
              <p>{kit.description}</p>
              <span className="muted small">
                {kit.assets.length} assets · {kit.exportCount ?? 0} exports · {kit.market} · v{kit.version}
              </span>
            </div>
            <Link className="cardfoot" href={`/admin/library/${kit.id}`}>
              Manage kit <span>→</span>
            </Link>
          </article>
        ))}
        {!filtered.length && <div className="panel wide">No matching campaign kits.</div>}
      </div>
    </>
  );
}
