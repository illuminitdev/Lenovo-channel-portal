'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Role } from '@/lib/types';
import { brand } from '@/lib/brand';

const brandName = brand.name;

const ROLE_LABELS: Record<Role, string> = {
  PARTNER: 'Partner marketer',
  REVIEWER: 'Programme reviewer',
  ADMIN: 'Tenant admin',
  PLATFORM_ADMIN: 'Platform admin',
};

const MANAGEABLE_ROLES: [Role, string][] = [
  ['PARTNER', 'Partner marketer'],
  ['REVIEWER', 'Programme reviewer'],
];

/**
 * Role select plus partner organisation select. Tenant admins can only provision
 * partner marketers and programme reviewers (admins cannot be created from the UI).
 */
export function RoleFields({
  defaultRole,
  defaultPartnerId,
  partners,
  lockedAdmin,
}: {
  defaultRole: Role;
  defaultPartnerId?: number | null;
  partners: { id: number; name: string; code: string }[];
  lockedAdmin?: boolean;
}) {
  const isAdmin = lockedAdmin || defaultRole === 'ADMIN';
  const [role, setRole] = useState<Role>(isAdmin ? 'ADMIN' : defaultRole);

  return (
    <>
      <div className="field">
        <label htmlFor="u-role">Role</label>
        {isAdmin ? (
          <>
            <input type="hidden" name="role" value="ADMIN" />
            <input id="u-role" value={ROLE_LABELS.ADMIN} readOnly disabled style={{ opacity: 0.8 }} />
          </>
        ) : (
          <select id="u-role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {MANAGEABLE_ROLES.map(([v, l]) => (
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
      ) : (
        <div className="field">
          <label>Organisation</label>
          <input value={`${brandName} programme team`} readOnly />
        </div>
      )}
    </>
  );
}
