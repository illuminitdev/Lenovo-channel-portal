'use client';

import { usePathname } from 'next/navigation';
import type { Role } from '@/lib/types';

type Title = [title: string, description: string];

/** Title and one-line description for each page, matched by URL (first match wins). */
const TITLES: [RegExp, Title | ((role: Role) => Title)][] = [
  [/^\/$/, (role) => (role === 'REVIEWER' ? ['Programme overview', 'Funding, campaigns and claims across all partners.'] : ['Overview', 'Your next steps, funding and campaign progress.'])],
  [/^\/funding\/new$/, ['Request funding', 'Plan an activity and request funding before committing spend.']],
  [/^\/funding\/\d+$/, ['Funding request', 'Activity details, budget and programme decision.']],
  [/^\/(funding|claims)$/, ['Funding & claims', 'Track funding requests and claims through to reimbursement.']],
  [/^\/campaigns$/, ['My campaigns', 'Every campaign follows five steps, from funding request to claim.']],
  [/^\/campaigns\/\d+/, ['Campaign', 'Funding, assets, performance, proof of execution and claim.']],
  [/^\/library\/[^/]+\/customise$/, ['Customise campaign', 'Add your partner details to the approved campaign kit.']],
  [/^\/library\/[^/]+$/, ['Campaign kit', 'Brief, assets and readiness checklist.']],
  [/^\/library$/, ['Campaign library', 'Approved kits to plan, customise and run your next campaign.']],
  [/^\/enablement$/, ['Enablement', 'Short modules that prepare your team to run campaigns.']],
  [/^\/reports$/, ['Reports', 'Campaign performance, claims and payments by quarter.']],
  [/^\/review$/, ['Review queue', 'Funding, assets and claims waiting for a decision.']],
  [/^\/partners\/\d+$/, ['Partner profile', 'Organisation, contacts, segment and points.']],
  [/^\/partners$/, ['Partner network', 'Every partner organisation in the programme.']],
  [/^\/profile$/, (role) => (role === 'REVIEWER' ? ['Profile', 'Your reviewer account details and sign-in password.'] : ['Profile', 'Your organisation, contacts and programme segment.'])],
  [/^\/benefits/, ['Benefits', 'Programme support you can request.']],
  [/^\/rewards$/, ['Rewards', 'Earn points for approved activity and redeem them.']],
  [/^\/administration$/, ['Administration', 'Decide partner benefit and reward requests.']],
  [/^\/admin$/, ['Overview', 'Partner organisations, reviewers, accounts and activity.']],
  [/^\/admin\/requests$/, ['Access requests', 'Review partner and reviewer signup requests.']],
  [/^\/admin\/reviewers$/, ['Reviewers', 'Manage programme reviewers.']],
  [/^\/admin\/users\/new$/, ['Add user', 'Create a partner or reviewer account.']],
  [/^\/admin\/users\/\d+$/, ['Manage user', 'Account details, password and access.']],
  [/^\/admin\/users/, ['Users', 'Manage partner and reviewer accounts.']],
  [/^\/admin\/partners\/new$/, ['Add organisation', 'Create a partner organisation.']],
  [/^\/admin\/partners\/\d+$/, ['Edit organisation', 'Organisation details, segment, status and budget.']],
  [/^\/admin\/partners$/, ['Partners', 'Manage partner organisations.']],
  [/^\/admin\/library\/\d+$/, ['Edit campaign kit', 'Update kit details, assets and metadata.']],
  [/^\/admin\/library$/, ['Campaign library', 'Create and manage approved campaign kits for partners.']],
  [/^\/admin\/settings$/, ['Settings', 'Programme rules used across the portal.']],
  [/^\/admin\/profile$/, ['Profile', 'Your admin account and sign-in password.']],
  [/^\/main-admin\/new$/, ['Add admin', 'Create an admin account and send a login invite.']],
  [/^\/main-admin\/profile$/, ['Profile', 'Your Super Admin account and sign-in password.']],
  [/^\/main-admin\/\d+$/, ['Manage admin', 'Account details, password, and portal visibility.']],
  [/^\/main-admin$/, ['Admins', 'Create and manage admin accounts.']],
];

export function TopbarTitle({ role }: { role: Role }) {
  const path = usePathname();
  const match = TITLES.find(([re]) => re.test(path))?.[1];
  if (!match) return <div className="topbar-title" />;
  const [title, description] = typeof match === 'function' ? match(role) : match;
  return (
    <div className="topbar-title">
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}
