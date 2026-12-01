import { changePassword } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { Badge, PageHead } from '@/components/ui';
import { PasswordCard } from '@/components/ProfileCards';

export const metadata = { title: 'Profile' };

export default async function PlatformProfilePage() {
  const me = await requireUser('PLATFORM_ADMIN');

  return (
    <>
      <PageHead role={me.role} title="Profile" sub="Your platform admin account and sign-in password." />
      <div className="grid">
        <section className="panel">
          <div className="panelhead plain">
            <h2>Account details</h2>
          </div>
          <div className="kv">
            <span>Name</span>
            <strong>{me.name}</strong>
          </div>
          <div className="kv">
            <span>Email (used to sign in)</span>
            <strong>{me.email}</strong>
          </div>
          <div className="kv">
            <span>Role</span>
            <strong>Platform admin</strong>
          </div>
          <div className="kv">
            <span>Scope</span>
            <strong>All company workspaces</strong>
          </div>
          <div className="kv">
            <span>Status</span>
            <strong>
              <Badge>Active</Badge>
            </strong>
          </div>
        </section>
        <PasswordCard action={changePassword} />
      </div>
    </>
  );
}
