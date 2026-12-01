import Link from 'next/link';
import { LuLogOut } from 'react-icons/lu';
import { apiGet } from '@/lib/api';
import { logout } from '@/lib/actions';
import { brand } from '@/lib/brand';
import { homeFor, requireUser } from '@/lib/session';
import { SideNav } from '@/components/SideNav';
import { NotificationBell } from '@/components/NotificationBell';

const ROLE_LABEL = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
  ADMIN: 'Tenant admin',
  PLATFORM_ADMIN: 'Platform admin',
} as const;

/** Shell for every signed-in page: top bar with logo and bell, sidebar with navigation and sign-out. */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const isAdmin = user.role === 'ADMIN';
  const isPlatformAdmin = user.role === 'PLATFORM_ADMIN';
  let queueCount = 0;
  if (user.role === 'REVIEWER') {
    // One small count query instead of loading the whole review queue on every page.
    queueCount = (await apiGet<{ count: number }>('/reviews/count')).count;
  } else if (isPlatformAdmin) {
    queueCount = (await apiGet<{ count: number }>('/platform/requests/count')).count;
  }

  return (
    <div className="shell">
      <header className="topbar">
        <Link href={homeFor(user.role)} className="brand">
          <img className="wordmark-logo" src={brand.logo} alt={brand.name} />
          <span className="brand-divider" aria-hidden="true" />
          <span className="brand-product">{brand.product}</span>
        </Link>
        <div className="topright">
          <NotificationBell />
        </div>
      </header>
      <aside className="sidebar">
        <div className="org">
          <span className="avatar">{(user.partner?.name ?? user.tenant?.name ?? brand.name).charAt(0)}</span>
          <div>
            <strong>
              {user.partner?.name ??
                user.tenant?.name ??
                (isPlatformAdmin ? 'Platform administration' : isAdmin ? 'Tenant administration' : `${brand.name} programme team`)}
            </strong>
            <small>{brand.market}</small>
          </div>
        </div>
        <SideNav role={user.role} queueCount={queueCount} />
        <div className="sidebar-foot">
          <div className="sidebar-user">
            <strong>{user.name}</strong>
            <small>{ROLE_LABEL[user.role]}</small>
          </div>
          <form action={logout}>
            <button className="signout">
              <LuLogOut aria-hidden />
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <main id="main">{children}</main>
    </div>
  );
}
