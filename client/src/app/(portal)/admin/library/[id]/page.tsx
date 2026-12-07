import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { archiveKit, deleteKit, removeKitAssetFile, updateKit, uploadKitAssetFile } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { Badge, Flash, Kv, PageHead } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { KitForm, type AdminKit } from '../../shared';

export const metadata = { title: 'Edit campaign kit' };

const SAVED: Record<string, string> = {
  created: 'Campaign kit created. Upload master asset files below.',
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
        <div>
          <section className="panel">
            <h2>Kit details &amp; assets</h2>
            <KitForm action={updateKit.bind(null, kit.id)} kit={kit} />
          </section>

          <section className="panel">
            <h2>Master asset files</h2>
            <p className="muted small">Upload approved master files (PDF, PPTX, images, ZIP, or copy docs) so partners and reviewers can preview and download them directly from the Campaign library.</p>
            {kit.assets.map((a, i) => (
              <div key={`${a.name}-${i}`} className="readiness-row readiness-card">
                <div className="kv" style={{ marginBottom: 8 }}>
                  <div>
                    <strong>
                      0{i + 1} · {a.name}
                    </strong>
                    <div className="muted small">{a.detail}</div>
                  </div>
                  {a.fileId && a.fileName ? (
                    <div className="readiness-meta">
                      <a className="poe-link" href={`/download/kits/${kit.slug}/assets/${i}/file?download=1`}>
                        {a.fileName} ↓
                      </a>
                      <ActionForm action={removeKitAssetFile.bind(null, kit.id, i)}>
                        <button type="submit" className="textbutton muted small">
                          Remove
                        </button>
                      </ActionForm>
                    </div>
                  ) : (
                    <span className="muted small">No file attached</span>
                  )}
                </div>
                <ActionForm action={uploadKitAssetFile.bind(null, kit.id, i)} resetOnSuccess>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input type="file" name="file" required aria-label={`Upload master file for ${a.name}`} />
                    <Submit secondary>{a.fileId ? 'Replace file' : 'Upload file'}</Submit>
                  </div>
                </ActionForm>
              </div>
            ))}
          </section>
        </div>

        <div>
          <section className="panel">
            <h3>Summary</h3>
            <Kv k="Slug" v={kit.slug} />
            <Kv k="Status" v={<Badge>{isArchived ? 'Archived' : 'Active'}</Badge>} />
            <Kv k="Assets" v={kit.assets.length} />
            <Kv k="Exports / downloads" v={kit.exportCount ?? 0} />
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
