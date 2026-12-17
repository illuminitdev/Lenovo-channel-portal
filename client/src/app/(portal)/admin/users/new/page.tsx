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
      <PageHead
        role={me.role}
        title={me.role === 'SUPER_ADMIN' ? 'Add customer admin' : 'Add a user'}
        sub={
          me.role === 'SUPER_ADMIN'
            ? 'Create a Lenovo admin account. Leave temporary password blank to auto-generate and email a login invite.'
            : 'Create a partner marketer or programme reviewer account. Set a temporary password or leave it blank to auto-generate and email a login invite.'
        }
      />
      <section className="panel narrow">
        <UserForm action={createUser} partners={partners} workspaces={workspaces} canManageAdmins={me.role === 'SUPER_ADMIN'} />
      </section>
    </>
  );
}
