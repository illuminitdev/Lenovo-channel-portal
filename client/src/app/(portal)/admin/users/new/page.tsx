import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { createUser } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { PageHead } from '@/components/ui';
import { UserForm, type AdminPartner, type AdminWorkspace } from '../../shared';

export const metadata = { title: 'Add user' };

export default async function NewUserPage() {
  const me = await requireUser('ADMIN');
  const [partners, workspaces] = await Promise.all([
    apiGet<AdminPartner[]>('/admin/partners'),
    apiGet<AdminWorkspace[]>('/admin/workspaces'),
  ]);
  return (
    <>
      <div className="breadcrumb">
        <Link href="/admin/users">Users</Link> / Add user
      </div>
      <PageHead role={me.role} title="Add a user" sub="Create a partner marketer or programme reviewer account with a temporary password." />
      <section className="panel narrow">
        <UserForm action={createUser} partners={partners} workspaces={workspaces} />
      </section>
    </>
  );
}
