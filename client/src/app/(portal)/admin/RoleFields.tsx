'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Role } from '@/lib/types';

const ROLE_LABELS: Record<Role, string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super admin',
};

const BASE_ROLES: [Role, string][] = [
  ['PARTNER', 'Partner marketer'],
  ['REVIEWER', 'Programme reviewer'],
];

const SUPER_ADMIN_CREATABLE_ROLES: [Role, string][] = [
  ...BASE_ROLES,
  ['ADMIN', 'Admin'],
];

/**
 * Role select plus partner organisation select.
 */
export function RoleFields({
  defaultRole,
  defaultPartnerId,
  defaultPartnerIds = [],
  partners,
  lockedAdmin,
  canManageAdmins,
}: {
  defaultRole: Role;
  defaultTenantId?: number | null;
  defaultPartnerId?: number | null;
  defaultPartnerIds?: number[];
  workspaces?: { id: number; name: string }[];
  partners: { id: number; name: string; code: string; tenantId?: number }[];
  lockedAdmin?: boolean;
  canManageAdmins?: boolean;
}) {
  const effectiveRole: Role = canManageAdmins && defaultRole !== 'SUPER_ADMIN' ? 'ADMIN' : defaultRole;
  const isLockedRole = lockedAdmin || effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'ADMIN';
  const [role, setRole] = useState<Role>(effectiveRole);
  const roleOptions = BASE_ROLES;

  return (
    <>
      <div className="field">
        <label htmlFor="u-role">Role</label>
        {isLockedRole ? (
          <>
            <input type="hidden" name="role" value={effectiveRole} />
            <input id="u-role" value={ROLE_LABELS[effectiveRole]} readOnly disabled style={{ opacity: 0.8 }} />
          </>
        ) : (
          <select id="u-role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roleOptions.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        )}
      </div>

      {role === 'PARTNER' ? (
        <div className="field">
          <label htmlFor="u-partner">Partner organisation</label>
          {partners.length ? (
            <>
              <select id="u-partner" name="partnerId" required defaultValue={defaultPartnerId ?? ''}>
                <option value="" disabled>
                  Choose the partner organisation…
                </option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
              <small className="muted">The partner sees only this organisation’s data.</small>
            </>
          ) : (
            <div className="empty-hint">
              No partner organisations yet. A partner marketer must belong to one.
              <br />
              <Link href="/admin/partners/new">＋ Add organisation first →</Link>
            </div>
          )}
        </div>
      ) : role === 'REVIEWER' ? (
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <label>Assigned partner organisations</label>
          {partners.length ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 'var(--radius)', background: 'var(--surface-alt)' }}>
              {partners.map((p) => (
                <label key={p.id} className="check" style={{ padding: '2px 0', margin: 0, fontSize: 13 }}>
                  <input type="checkbox" name="partnerIds" value={p.id} defaultChecked={defaultPartnerIds.includes(p.id)} />
                  <span>
                    {p.name} ({p.code})
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <div className="empty-hint">No partner organisations yet.</div>
          )}
          <small className="muted">Reviewers only see and decide items for their assigned partners. Unassigned reviewers see no partners.</small>
        </div>
      ) : (
        <div className="field">
          <label>Organisation</label>
          <input value="Portal administration" readOnly />
        </div>
      )}
    </>
  );
}
