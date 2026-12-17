'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { IconType } from 'react-icons';
import {
  LuAward,
  LuBuilding2,
  LuChartColumn,
  LuClipboardCheck,
  LuGift,
  LuGraduationCap,
  LuInfo,
  LuLayoutDashboard,
  LuLibrary,
  LuMegaphone,
  LuNetwork,
  LuPoundSterling,
  LuSettings,
  LuUserRound,
  LuShieldCheck,
  LuUsers,
} from 'react-icons/lu';
import type { Role } from '@/lib/types';

type Item = [href: string, Icon: IconType, label: string, guide: string];

const ROLE_GUIDE_TAG: Record<Role, string> = {
  PARTNER: 'Partner guide',
  REVIEWER: 'Reviewer guide',
  ADMIN: 'Admin guide',
  SUPER_ADMIN: 'Super Admin guide',
};

const ADMIN_NAV: { main: Item[]; programme?: Item[] } = {
  main: [
    ['/admin', LuLayoutDashboard, 'Overview', 'Platform overview of organisations, reviewers, and audit logs.'],
    ['/admin/partners', LuBuilding2, 'Partners', 'Create and manage partner organisations, segments, status, and budgets.'],
    ['/admin/reviewers', LuShieldCheck, 'Reviewers', 'Manage programme reviewer accounts and review permissions.'],
    ['/admin/users', LuUsers, 'All users', 'Create, edit, reset passwords, or deactivate partner and reviewer accounts.'],
    ['/admin/library', LuLibrary, 'Campaign library', 'Create, edit, and publish approved campaign kits for partners.'],
    ['/admin/settings', LuSettings, 'Settings', 'Configure global programme rules and defaults used across the portal.'],
    ['/admin/profile', LuUserRound, 'Profile', 'Update your admin account details and sign-in password.'],
  ],
};

const NAV: Record<Role, { main: Item[]; programme?: Item[] }> = {
  PARTNER: {
    main: [
      ['/', LuLayoutDashboard, 'Overview', 'Your partner home: next actions, active campaigns, and funding summary.'],
      ['/funding', LuPoundSterling, 'Funding & claims', 'Request MDF funding before spend and submit claims for reimbursement.'],
      ['/campaigns', LuMegaphone, 'My campaigns', 'Track your approved campaigns from asset approval to proof of execution.'],
      ['/library', LuLibrary, 'Campaign library', 'Browse Lenovo campaign kits and customise them with your partner details.'],
      ['/enablement', LuGraduationCap, 'Enablement', 'Complete short learning modules to prepare your team before launching.'],
      ['/reports', LuChartColumn, 'Reports', 'View your campaign performance, claims, and payouts by quarter.'],
    ],
    programme: [
      ['/profile', LuBuilding2, 'Profile', 'Check your partner organisation details, contacts, and programme tier.'],
      ['/benefits', LuGift, 'Benefits', 'Request partner benefits like campaign planning or content review.'],
      ['/rewards', LuAward, 'Rewards', 'See points earned from approved activity and redeem them for support.'],
    ],
  },
  REVIEWER: {
    main: [
      ['/', LuLayoutDashboard, 'Overview', 'Programme summary of pending reviews, approved funding, and partner activity.'],
      ['/review', LuClipboardCheck, 'Review queue', 'Review and decide on pending partner funding requests, assets, and claims.'],
      ['/funding', LuPoundSterling, 'Funding & claims', 'View and inspect all partner funding requests and claim payouts.'],
      ['/library', LuLibrary, 'Campaign library', 'Preview the approved campaign kits currently available to partners.'],
      ['/reports', LuChartColumn, 'Reports', 'Review programme-wide campaign performance, claims, and payouts by quarter.'],
    ],
    programme: [
      ['/partners', LuNetwork, 'Partner network', 'Browse all partner organisations, contacts, segments, and point balances.'],
      ['/administration', LuShieldCheck, 'Administration', 'Approve, schedule, or decline partner benefit and reward requests.'],
      ['/profile', LuUserRound, 'Profile', 'View your reviewer account details and change your sign-in password.'],
    ],
  },
  ADMIN: ADMIN_NAV,
  SUPER_ADMIN: {
    main: [
      ['/main-admin', LuUsers, 'Admins', 'Create, edit, reset passwords, or pause admin accounts.'],
      ['/main-admin/profile', LuUserRound, 'Profile', 'Update your Super Admin account details and sign-in password.'],
    ],
  },
};

type GuideState = {
  href: string;
  label: string;
  guide: string;
  top: number;
  left: number;
  pinned: boolean;
};

/** Sidebar links. Next.js <Link>: pages are server-rendered and open without a full reload. */
export function SideNav({ role, queueCount }: { role: Role; queueCount: number }) {
  const path = usePathname();
  const [activeGuide, setActiveGuide] = useState<GuideState | null>(null);

  useEffect(() => {
    setActiveGuide(null);
  }, [path, role]);

  useEffect(() => {
    if (!activeGuide?.pinned) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveGuide(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.nav-guide-btn')) setActiveGuide(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [activeGuide?.pinned]);

  const active = (href: string) =>
    href === '/' || href === '/admin'
      ? path === href
      : href === '/main-admin'
        ? path === '/main-admin' || (path.startsWith('/main-admin/') && !path.startsWith('/main-admin/profile'))
        : path === href || path.startsWith(href + '/') || (href === '/funding' && path === '/claims');

  const openGuide = (el: HTMLElement, item: Item, pinned: boolean) => {
    const rect = el.getBoundingClientRect();
    const clampedTop = Math.max(84, Math.min(window.innerHeight - 64, rect.top + rect.height / 2));
    setActiveGuide({
      href: item[0],
      label: item[2],
      guide: item[3],
      top: clampedTop,
      left: rect.right + 14,
      pinned,
    });
  };

  const link = (item: Item) => {
    const [href, Icon, label, guide] = item;
    const isGuideOpen = activeGuide?.href === href;
    return (
      <div key={href} className="nav-item">
        <div className="nav-row">
          <Link href={href} className={active(href) ? 'active' : undefined} aria-current={active(href) ? 'page' : undefined}>
            <Icon className="navicon" aria-hidden />
            <span className="navlabel">{label}</span>
            {(href === '/review' || href === '/admin/requests') && queueCount > 0 && <span className="navcount">{queueCount}</span>}
          </Link>
          <button
            type="button"
            className="nav-guide-btn"
            aria-label={`How ${label} is used`}
            aria-expanded={isGuideOpen}
            onMouseEnter={(e) => {
              if (!activeGuide?.pinned) openGuide(e.currentTarget, item, false);
            }}
            onMouseLeave={() => {
              if (!activeGuide?.pinned) setActiveGuide(null);
            }}
            onFocus={(e) => {
              if (!activeGuide?.pinned) openGuide(e.currentTarget, item, false);
            }}
            onBlur={() => {
              if (!activeGuide?.pinned) setActiveGuide(null);
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (activeGuide?.href === href && activeGuide.pinned) {
                setActiveGuide(null);
              } else {
                openGuide(e.currentTarget, item, true);
              }
            }}
          >
            <LuInfo aria-hidden />
          </button>
        </div>
        {isGuideOpen && (
          <p className="nav-guide-inline" role="note">
            {guide}
          </p>
        )}
      </div>
    );
  };

  const nav = NAV[role];
  return (
    <nav aria-label="Main">
      {nav.main.map(link)}
      {nav.programme && (
        <>
          <div className="nav-section">Partner programme</div>
          {nav.programme.map(link)}
        </>
      )}
      {activeGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="nav-guide-popover" role="tooltip" style={{ top: activeGuide.top, left: activeGuide.left }}>
            <span className="nav-guide-role">{ROLE_GUIDE_TAG[role]}</span>
            <strong>{activeGuide.label}</strong>
            <p>{activeGuide.guide}</p>
          </div>,
          document.body,
        )}
    </nav>
  );
}
