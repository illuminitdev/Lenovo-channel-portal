import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { archiveKit, deleteKit, updateKit } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { Badge, Flash, Kv, PageHead } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { KitForm, type AdminKit } from '../../shared';

export const metadata = { title: 'Edit campaign kit' };

const SAVED: Record<string, string> = {
  updated: 'Campaign kit updated.',
  archived: 'Campaign kit archived. It is now hidden from partners.',
  restored: 'Campaign kit restored to the partner library.',
};

export default async function EditKitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const me = await requireUser('ADMIN');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const [kit, query] = await Promise.all([apiGet<AdminKit>(`/admin/kits/${id}`), searchParams]);
  const isArchived = !!kit.archived;

  return (
    <>
      <div className="breadcrumb">
        <Link href="/admin/library">Campaign library</Link> / {kit.title}
      </div>
      <PageHead
        role={me.role}
        title={kit.title}
        sub={`${kit.code} · ${kit.type} · Version ${kit.version}`}
        action={<Badge>{isArchived ? 'Archived' : 'Active'}</Badge>}
      />

      <Flash message={query.saved ? SAVED[query.saved] : undefined} />

      <div className="grid">
        <section className="panel">
          <h2>Kit details &amp; assets</h2>
          <KitForm action={updateKit.bind(null, kit.id)} kit={kit} />
        </section>

        <div>
          <section className="panel">
            <h3>Summary</h3>
            <Kv k="Slug" v={kit.slug} />
            <Kv k="Status" v={<Badge>{isArchived ? 'Archived' : 'Active'}</Badge>} />
            <Kv k="Assets" v={kit.assets.length} />
            <Kv k="Linked funding requests" v={kit.fundingCount ?? 0} />
          </section>

          <section className="panel">
            <h3>{isArchived ? 'Restore campaign kit' : 'Archive campaign kit'}</h3>
            <p className="muted small">
              {isArchived
                ? 'This kit is currently hidden from the partner Campaign library. Restore it to make it available again.'
                : 'Hide this kit from the partner Campaign library while keeping all historical funding requests intact.'}
            </p>
            <ActionForm action={archiveKit.bind(null, kit.id, !isArchived)}>
              <Submit secondary={!isArchived}>{isArchived ? 'Restore kit' : 'Archive kit'}</Submit>
            </ActionForm>
          </section>

          <section className="panel danger-zone">
            <h3>Delete campaign kit</h3>
            {(kit.fundingCount ?? 0) > 0 ? (
              <p className="muted small">
                This kit is referenced by <strong>{kit.fundingCount}</strong> funding request(s) and cannot be deleted. Use <strong>Archive kit</strong> above instead.
              </p>
            ) : (
              <>
                <p className="muted small">Permanently remove this kit from the Campaign library. This cannot be undone.</p>
                <ActionForm action={deleteKit.bind(null, kit.id)} confirm={`Delete "${kit.title}"? This cannot be undone.`}>
                  <Submit danger>Delete kit</Submit>
                </ActionForm>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
