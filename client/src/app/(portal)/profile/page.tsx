import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { changePassword } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import type { Partner } from '@/lib/types';
import { Crumbs, Kv, PageHead } from '@/components/ui';
import { PartnerProfile } from '@/components/PartnerProfile';
import { PasswordCard } from '@/components/ProfileCards';

export const metadata = { title: 'Profile' };

export default async function ProfilePage() {
  const user = await requireUser('PARTNER', 'REVIEWER');
  if (user.role === 'PARTNER') {
    return <PartnerProfile user={user} idKey="me" />;
  }

  const assignedPartners = await apiGet<Partner[]>('/partners');

  return (
    <>
      <Crumbs items={['Profile']} />
      <PageHead role={user.role} title="Profile" sub="Your programme reviewer account, assigned partners, and sign-in password." />
      <div className="grid">
        <section className="panel">
          <div className="panelhead plain">
            <h2>Account details</h2>
          </div>
          <Kv k="Name" v={user.name} />
          <Kv k="Email (used to sign in)" v={user.email} />
          <Kv k="Role" v="Programme reviewer" />
          <Kv k="Workspace" v={user.tenant?.name ?? 'Programme team'} />
          <Kv
            k="Assigned partners"
            v={
              assignedPartners.length ? (
                <span>
                  {assignedPartners.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ', '}
                      <Link href={`/partners/${p.id}`}>
                        {p.name} ({p.code})
                      </Link>
                    </span>
                  ))}
                </span>
              ) : (
                <span className="muted">No partners assigned</span>
              )
            }
          />
        </section>
        <PasswordCard action={changePassword} />
      </div>
    </>
  );
}
