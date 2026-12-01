import Link from 'next/link';
import type { FormState } from '@/lib/actions';
import type { Role } from '@/lib/types';
import { ActionForm, Submit } from '@/components/forms';
import { DialogCancel } from '@/components/Modal';
import { RoleFields } from './RoleFields';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  partner: { id: number; name: string; code: string } | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminPartner {
  id: number;
  code: string;
  name: string;
  contact: string;
  email: string;
  focus: string;
  segment: 'Strategic' | 'Growth';
  owner: string;
  status: 'Active' | 'Invited' | 'Suspended' | 'Archived';
  annualBudget: number;
  goal: string;
  userCount?: number;
  fundingCount?: number;
  users?: {
    id: number;
    name: string;
    email: string;
    role: Role;
    active: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  }[];
}

export const ROLE_LABELS: Record<Role, string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
  ADMIN: 'Tenant admin',
  PLATFORM_ADMIN: 'Platform admin',
};

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Create or edit a user account. */
export function UserForm({
  action,
  user,
  partners,
  isSelf,
  inModal,
}: {
  action: Action;
  user?: AdminUser;
  partners: AdminPartner[];
  isSelf?: boolean;
  /** Rendered inside a floating window: Cancel closes it instead of navigating. */
  inModal?: boolean;
}) {
  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="u-name">Full name</label>
          <input id="u-name" name="name" required maxLength={80} defaultValue={user?.name} />
        </div>
        <div className="field">
          <label htmlFor="u-email">Email (used to sign in)</label>
          <input id="u-email" name="email" type="email" required defaultValue={user?.email} />
        </div>
        <RoleFields
          defaultRole={user?.role ?? 'PARTNER'}
          defaultPartnerId={user?.partner?.id ?? null}
          partners={partners.map((p) => ({ id: p.id, name: p.name, code: p.code }))}
          lockedAdmin={isSelf}
        />
      </div>
      {!user && (
        <div className="field">
          <label htmlFor="u-password">Temporary password (min. 8 characters)</label>
          <input id="u-password" name="password" type="text" required minLength={8} autoComplete="new-password" />
        </div>
      )}
      {user && !isSelf && (
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={user.active} />
          Account active (unticked = cannot sign in)
        </label>
      )}
      <p className="muted small">
        Partner marketers see only their own organisation’s data. Reviewers audit and approve funding, assets, claims and partner requests.
      </p>
      <div className="actions">
        <Submit>{user ? 'Save changes' : 'Create user'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href="/admin/users">
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}

const FOCUSES = ['ThinkPad workplace', 'ThinkSystem infrastructure', 'ThinkStation creators'];

/** Create or edit a partner organisation. */
export function PartnerForm({ action, partner, inModal }: { action: Action; partner?: AdminPartner; inModal?: boolean }) {
  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="o-name">Organisation name</label>
          <input id="o-name" name="name" required maxLength={80} defaultValue={partner?.name} />
        </div>
        <div className="field">
          <label htmlFor="o-owner">Programme owner</label>
          <input id="o-owner" name="owner" required maxLength={80} defaultValue={partner?.owner} />
        </div>
        <div className="field">
          <label htmlFor="o-contact">Primary contact</label>
          <input id="o-contact" name="contact" required maxLength={80} defaultValue={partner?.contact} />
        </div>
        <div className="field">
          <label htmlFor="o-email">Contact email</label>
          <input id="o-email" name="email" type="email" required defaultValue={partner?.email} />
        </div>
        <div className="field">
          <label htmlFor="o-focus">Solution focus</label>
          <select id="o-focus" name="focus" defaultValue={partner?.focus ?? FOCUSES[0]}>
            {FOCUSES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="o-segment">Segment</label>
          <select id="o-segment" name="segment" defaultValue={partner?.segment ?? 'Growth'}>
            <option>Strategic</option>
            <option>Growth</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="o-status">Status</label>
          <select id="o-status" name="status" defaultValue={partner?.status ?? 'Invited'}>
            <option>Active</option>
            <option>Invited</option>
            <option>Suspended</option>
            <option>Archived</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="o-budget">Annual MDF budget (£)</label>
          <input
            id="o-budget"
            name="annualBudget"
            type="number"
            min="0"
            step="100"
            placeholder={partner ? '' : 'Default from settings'}
            defaultValue={partner?.annualBudget}
          />
        </div>
      </div>
      <div className="actions">
        <Submit>{partner ? 'Save changes' : 'Create organisation'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href="/admin/partners">
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}

/** Quick form to add a marketer directly to a specific partner organisation. */
export function QuickAddPartnerUserForm({ partnerId, action }: { partnerId: number; action: Action }) {
  return (
    <ActionForm action={action}>
      <input type="hidden" name="role" value="PARTNER" />
      <input type="hidden" name="partnerId" value={partnerId} />
      <div className="fields">
        <div className="field">
          <label htmlFor="pu-name">Full name</label>
          <input id="pu-name" name="name" required maxLength={80} placeholder="e.g. Alex Morgan" />
        </div>
        <div className="field">
          <label htmlFor="pu-email">Email (sign-in username)</label>
          <input id="pu-email" name="email" type="email" required placeholder="marketer@partner.com" />
        </div>
        <div className="field">
          <label htmlFor="pu-password">Temporary password</label>
          <input id="pu-password" name="password" type="text" required minLength={8} defaultValue="Partner2026!" />
        </div>
      </div>
      <p className="muted small">This user will be granted access immediately with the Partner marketer role.</p>
      <div className="actions">
        <Submit>Create partner user →</Submit>
        <DialogCancel />
      </div>
    </ActionForm>
  );
}

/** Quick form to add an internal programme reviewer. */
export function QuickAddReviewerForm({ action }: { action: Action }) {
  return (
    <ActionForm action={action}>
      <input type="hidden" name="role" value="REVIEWER" />
      <div className="fields">
        <div className="field">
          <label htmlFor="rv-name">Full name</label>
          <input id="rv-name" name="name" required maxLength={80} placeholder="e.g. Sarah Jenkins" />
        </div>
        <div className="field">
          <label htmlFor="rv-email">Reviewer email address</label>
          <input id="rv-email" name="email" type="email" required placeholder="reviewer@lenovo.com" />
        </div>
        <div className="field">
          <label htmlFor="rv-password">Temporary password</label>
          <input id="rv-password" name="password" type="text" required minLength={8} defaultValue="Reviewer2026!" />
        </div>
      </div>
      <p className="muted small">Reviewers audit and approve MDF funding requests, creative assets, and reimbursement claims.</p>
      <div className="actions">
        <Submit>Create reviewer →</Submit>
        <DialogCancel />
      </div>
    </ActionForm>
  );
}
