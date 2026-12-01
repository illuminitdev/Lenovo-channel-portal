import Link from 'next/link';
import type { FormState } from '@/lib/actions';
import { ActionForm, Submit } from '@/components/forms';
import { DialogCancel } from '@/components/Modal';

export interface PlatformTenant {
  id: number;
  name: string;
  slug: string;
  status: 'Active' | 'Suspended';
  createdAt: string;
  adminCount?: number;
  userCount?: number;
  partnerCount?: number;
  fundingCount?: number;
  admins?: {
    id: number;
    name: string;
    email: string;
    active: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  }[];
  users?: {
    id: number;
    name: string;
    email: string;
    role: 'PARTNER' | 'REVIEWER';
    active: boolean;
    partnerName: string | null;
    partnerCode: string | null;
    lastLoginAt: string | null;
    createdAt: string;
  }[];
}

export interface PlatformAdminUser {
  id: number;
  name: string;
  email: string;
  role: 'ADMIN';
  active: boolean;
  tenant: { id: number; name: string; slug: string; status: 'Active' | 'Suspended' } | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AccessRequest {
  id: number;
  name: string;
  email: string;
  companyName: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  decisionNote: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  tenantId: number | null;
  tenantName: string | null;
  createdAt: string;
}

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

export function TenantForm({ action, tenant, inModal }: { action: Action; tenant?: PlatformTenant; inModal?: boolean }) {
  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="t-name">Company name</label>
          <input id="t-name" name="name" required maxLength={80} placeholder="e.g. Acme Ltd" defaultValue={tenant?.name} />
        </div>
        <div className="field">
          <label htmlFor="t-status">Workspace status</label>
          <select id="t-status" name="status" defaultValue={tenant?.status ?? 'Active'}>
            <option value="Active">Active</option>
            <option value="Suspended">Suspended</option>
          </select>
        </div>
      </div>
      <div className="actions">
        <Submit>{tenant ? 'Save changes' : 'Create tenant'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href="/platform/tenants">
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}

export function TenantAdminForm({
  action,
  admin,
  tenants,
  inModal,
}: {
  action: Action;
  admin?: PlatformAdminUser;
  tenants: PlatformTenant[];
  inModal?: boolean;
}) {
  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="ta-name">Full name</label>
          <input id="ta-name" name="name" required maxLength={80} placeholder="e.g. Alex Morgan" defaultValue={admin?.name} />
        </div>
        <div className="field">
          <label htmlFor="ta-email">Email (used to sign in)</label>
          <input id="ta-email" name="email" type="email" required placeholder="admin@company.com" defaultValue={admin?.email} />
        </div>
        <div className="field">
          <label htmlFor="ta-tenant">Company workspace (tenant)</label>
          <select id="ta-tenant" name="tenantId" required defaultValue={admin?.tenant?.id ?? ''}>
            <option value="" disabled>
              Choose a tenant…
            </option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.status})
              </option>
            ))}
          </select>
        </div>
      </div>
      {!admin && (
        <div className="field">
          <label htmlFor="ta-password">Temporary password (min. 8 characters)</label>
          <input id="ta-password" name="password" type="text" required minLength={8} autoComplete="new-password" />
        </div>
      )}
      {admin && (
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={admin.active} />
          Account active (unticked = cannot sign in)
        </label>
      )}
      <div className="actions">
        <Submit>{admin ? 'Save changes' : 'Create tenant admin'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href={admin?.tenant ? `/platform/tenants/${admin.tenant.id}` : '/platform/tenants'}>
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}

export function QuickAddTenantAdminForm({ tenantId, action }: { tenantId: number; action: Action }) {
  return (
    <ActionForm action={action}>
      <input type="hidden" name="tenantId" value={tenantId} />
      <div className="fields">
        <div className="field">
          <label htmlFor="qta-name">Full name</label>
          <input id="qta-name" name="name" required maxLength={80} placeholder="e.g. Alex Morgan" />
        </div>
        <div className="field">
          <label htmlFor="qta-email">Email (used to sign in)</label>
          <input id="qta-email" name="email" type="email" required placeholder="admin@company.com" />
        </div>
        <div className="field">
          <label htmlFor="qta-password">Temporary password</label>
          <input id="qta-password" name="password" type="text" required minLength={8} defaultValue="TenantAdmin26!" />
        </div>
      </div>
      <div className="actions">
        <Submit>Create tenant admin →</Submit>
        <DialogCancel />
      </div>
    </ActionForm>
  );
}
