import Link from 'next/link';
import { createMainAdmin } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import { PageHead } from '@/components/ui';
import { CustomerAdminForm } from '../CustomerAdminForm';

export const metadata = { title: 'Add admin' };

export default async function NewMainAdminPage() {
  const me = await requireUser('SUPER_ADMIN');
  return (
    <>
      <div className="breadcrumb">
        <Link href="/main-admin">Admins</Link> / Add admin
      </div>
      <PageHead
        role={me.role}
        title="Add admin"
        sub="Create an admin account. Leave temporary password blank to auto-generate and email a login invite."
      />
      <section className="panel narrow">
        <CustomerAdminForm action={createMainAdmin} />
      </section>
    </>
  );
}
