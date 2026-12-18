import Link from 'next/link';
import type { FormState } from '@/lib/actions';
import type { Role } from '@/lib/types';
import { ActionForm, Submit } from '@/components/forms';
import { DialogCancel } from '@/components/Modal';
import { RoleFields } from './RoleFields';

export interface AdminWorkspace {
  id: number;
  name: string;
  slug: string;
  status: 'Active' | 'Suspended';
  createdAt: string;
  partnerCount?: number;
  reviewerCount?: number;
  userCount?: number;
  fundingCount?: number;
  partners?: AdminPartner[];
  users?: {
    id: number;
    name: string;
    email: string;
    role: Role;
    active: boolean;
    partnerName: string | null;
    lastLoginAt: string | null;
    createdAt: string;
  }[];
}

export interface AccessRequest {
  id: number;
  name: string;
  email: string;
  requestedRole: 'PARTNER' | 'REVIEWER';
  companyName: string | null;
  status: 'Pending' | 'Approved' | 'Rejected';
  decisionNote: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  tenantId: number | null;
  tenantName: string | null;
  createdAt: string;
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  partner: { id: number; name: string; code: string } | null;
  assignedPartners?: { id: number; name: string; code: string }[];
  tenant: { id: number; name: string } | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminPartner {
  id: number;
  tenantId: number;
  tenantName?: string;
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

export interface AdminKit {
  id: number;
  slug: string;
  code: string;
  title: string;
  type: string;
  description: string;
  audience: string;
  channel: string;
  prepTime: string;
  market: string;
  version: string;
  expiry: string;
  assets: { name: string; detail: string; customisable: boolean; fileId?: string; fileName?: string; fileMime?: string; fileSize?: number }[];
  archived?: boolean;
  fundingCount?: number;
  customisationCount?: number;
  exportCount?: number;
}

export const ROLE_LABELS: Record<Role, string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super admin',
};

export function userStatus(u: { active: boolean; lastLoginAt?: string | null }): 'Invited' | 'Active' | 'Paused' {
  if (!u.active) return 'Paused';
  return u.lastLoginAt ? 'Active' : 'Invited';
}

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

export function WorkspaceForm({ action, workspace, inModal }: { action: Action; workspace?: AdminWorkspace; inModal?: boolean }) {
  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="w-name">Workspace name</label>
          <input id="w-name" name="name" required maxLength={80} placeholder="e.g. Acme Ltd" defaultValue={workspace?.name} />
        </div>
        <div className="field">
          <label htmlFor="w-status">Status</label>
          <select id="w-status" name="status" defaultValue={workspace?.status ?? 'Active'}>
            <option value="Active">Active</option>
            <option value="Suspended">Suspended</option>
          </select>
        </div>
      </div>
      <div className="actions">
        <Submit>{workspace ? 'Save changes' : 'Create workspace'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href="/admin/workspaces">
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}

/** Create or edit a user account. */
export function UserForm({
  action,
  user,
  partners,
  workspaces,
  isSelf,
  inModal,
  canManageAdmins,
}: {
  action: Action;
  user?: AdminUser;
  partners: AdminPartner[];
  workspaces: { id: number; name: string }[];
  isSelf?: boolean;
  inModal?: boolean;
  canManageAdmins?: boolean;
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
          defaultTenantId={user?.tenant?.id ?? workspaces[0]?.id ?? null}
          defaultPartnerId={user?.partner?.id ?? null}
          defaultPartnerIds={user?.assignedPartners?.map((p) => p.id) ?? []}
          workspaces={workspaces}
          partners={partners.map((p) => ({ id: p.id, name: p.name, code: p.code, tenantId: p.tenantId }))}
          lockedAdmin={isSelf}
          canManageAdmins={canManageAdmins}
        />
      </div>
      {!user && (
        <div className="field">
          <label htmlFor="u-password">Temporary password (optional — min. 8 characters)</label>
          <input
            id="u-password"
            name="password"
            type="text"
            minLength={8}
            autoComplete="new-password"
            placeholder="Leave blank to auto-generate and email"
          />
        </div>
      )}
      {user && !isSelf && (
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={user.active} />
          Account active (unticked = paused / cannot sign in)
        </label>
      )}
      <div className="actions">
        <Submit>{user ? 'Save changes' : canManageAdmins ? 'Create admin' : 'Create user'} →</Submit>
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

/** Create or edit a partner organisation. */
export function PartnerForm({
  action,
  partner,
  workspaces: _workspaces,
  inModal,
}: {
  action: Action;
  partner?: AdminPartner;
  workspaces?: { id: number; name: string }[];
  inModal?: boolean;
}) {
  return (
    <ActionForm action={action}>
      {partner && <input type="hidden" name="tenantId" value={partner.tenantId} />}
      <input type="hidden" name="owner" value={partner?.owner ?? ''} />
      <div className="fields">
        <div className="field">
          <label htmlFor="o-name">Organisation name</label>
          <input id="o-name" name="name" required maxLength={80} defaultValue={partner?.name} />
        </div>
        <div className="field">
          <label htmlFor="o-contact">Primary contact name</label>
          <input id="o-contact" name="contact" required maxLength={80} placeholder="e.g. Alex Morgan" defaultValue={partner?.contact} />
        </div>
        <div className="field">
          <label htmlFor="o-email">Contact email</label>
          <input id="o-email" name="email" type="email" required defaultValue={partner?.email} />
        </div>
        <div className="field">
          <label htmlFor="o-focus">Solution focus</label>
          <input
            id="o-focus"
            name="focus"
            required
            maxLength={80}
            placeholder="e.g. Cloud infrastructure, Workplace devices"
            defaultValue={partner?.focus ?? ''}
          />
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
export function QuickAddPartnerUserForm({ partnerId, tenantId, action }: { partnerId: number; tenantId: number; action: Action }) {
  return (
    <ActionForm action={action}>
      <input type="hidden" name="role" value="PARTNER" />
      <input type="hidden" name="tenantId" value={tenantId} />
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
          <label htmlFor="pu-password">Temporary password (optional — min. 8 characters)</label>
          <input id="pu-password" name="password" type="text" minLength={8} autoComplete="new-password" placeholder="Leave blank to auto-generate and email" />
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
export function QuickAddReviewerForm({ action, partners = [] }: { action: Action; workspaces?: { id: number; name: string }[]; partners?: AdminPartner[] }) {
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
          <label htmlFor="rv-password">Temporary password (optional — min. 8 characters)</label>
          <input id="rv-password" name="password" type="text" minLength={8} autoComplete="new-password" placeholder="Leave blank to auto-generate and email" />
        </div>
      </div>
      {partners.length > 0 && (
        <div className="field">
          <label>Assigned partner organisations</label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 'var(--radius)', background: 'var(--surface-alt)' }}>
            {partners.map((p) => (
              <label key={p.id} className="check" style={{ padding: '2px 0', margin: 0, fontSize: 13 }}>
                <input type="checkbox" name="partnerIds" value={p.id} />
                <span>
                  {p.name} ({p.code})
                </span>
              </label>
            ))}
          </div>
          <small className="muted">Unassigned reviewers see no partners.</small>
        </div>
      )}
      <p className="muted small">Reviewers audit and approve MDF funding requests, creative assets, and reimbursement claims for their assigned partners.</p>
      <div className="actions">
        <Submit>Create reviewer →</Submit>
        <DialogCancel />
      </div>
    </ActionForm>
  );
}

const DEFAULT_KIT_ASSETS = [
  'Campaign brief and execution checklist | Approved master content',
  'Co-branded one-pager | Editable partner details · PDF | customisable',
  'Email invitation and follow-up copy | Approved master content',
  'Social visuals and copy | Approved master content',
].join('\n');

export function KitForm({ action, kit, inModal }: { action: Action; kit?: AdminKit; inModal?: boolean }) {
  const assetsDefault = kit
    ? kit.assets.map((a) => `${a.name} | ${a.detail}${a.customisable ? ' | customisable' : ''}`).join('\n')
    : DEFAULT_KIT_ASSETS;

  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="k-title">Kit title</label>
          <input id="k-title" name="title" required maxLength={100} placeholder="e.g. ThinkEdge AI" defaultValue={kit?.title} />
        </div>
        <div className="field">
          <label htmlFor="k-type">Solution / category</label>
          <input id="k-type" name="type" required maxLength={60} placeholder="e.g. Business PCs" defaultValue={kit?.type} />
        </div>
        <div className="field">
          <label htmlFor="k-audience">Audience</label>
          <input id="k-audience" name="audience" required maxLength={120} defaultValue={kit?.audience ?? 'Business & IT leaders'} />
        </div>
        <div className="field">
          <label htmlFor="k-channel">Channel</label>
          <input id="k-channel" name="channel" required maxLength={120} defaultValue={kit?.channel ?? 'Webinar + email'} />
        </div>
        <div className="field">
          <label htmlFor="k-prep">Estimated preparation</label>
          <input id="k-prep" name="prepTime" required maxLength={60} defaultValue={kit?.prepTime ?? '2–3 weeks'} />
        </div>
        <div className="field">
          <label htmlFor="k-market">Market / language</label>
          <input id="k-market" name="market" required maxLength={80} defaultValue={kit?.market ?? 'UK / English'} />
        </div>
        <div className="field">
          <label htmlFor="k-version">Version</label>
          <input id="k-version" name="version" required maxLength={20} defaultValue={kit?.version ?? '1.0'} />
        </div>
        <div className="field">
          <label htmlFor="k-expiry">Valid until</label>
          <input id="k-expiry" name="expiry" required maxLength={60} defaultValue={kit?.expiry ?? '31 December 2026'} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="k-desc">Description</label>
        <textarea id="k-desc" name="description" required maxLength={500} placeholder="Short overview of what this campaign kit covers." defaultValue={kit?.description} />
      </div>
      <div className="field">
        <label htmlFor="k-assets">Kit assets (one per line: Name | Detail | customisable)</label>
        <textarea id="k-assets" name="assetsText" required rows={5} defaultValue={assetsDefault} />
        <small className="muted">Add &quot;| customisable&quot; at the end of any line partners can edit.</small>
      </div>
      <div className="actions">
        <Submit>{kit ? 'Save changes' : 'Create kit'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href="/admin/library">
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}
