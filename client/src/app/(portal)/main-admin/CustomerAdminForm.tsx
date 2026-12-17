'use client';

import Link from 'next/link';
import type { FormState } from '@/lib/actions';
import { ActionForm, Submit } from '@/components/forms';
import { DialogCancel } from '@/components/Modal';
import type { AdminUser } from '../admin/shared';

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Create or edit a customer admin account (no locked Role field; uses Company name). */
export function CustomerAdminForm({
  action,
  user,
  inModal,
}: {
  action: Action;
  user?: AdminUser;
  inModal?: boolean;
}) {
  return (
    <ActionForm action={action}>
      <div className="fields">
        <div className="field">
          <label htmlFor="ca-name">Full name</label>
          <input id="ca-name" name="name" required maxLength={80} defaultValue={user?.name} />
        </div>
        <div className="field">
          <label htmlFor="ca-email">Email (used to sign in)</label>
          <input id="ca-email" name="email" type="email" required defaultValue={user?.email} />
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="ca-company">Company name</label>
          <input
            id="ca-company"
            name="companyName"
            required
            maxLength={80}
            placeholder="e.g. Acme Corp"
            defaultValue={user?.tenant?.name ?? ''}
          />
        </div>
      </div>
      {!user && (
        <div className="field">
          <label htmlFor="ca-password">Temporary password (optional — min. 8 characters)</label>
          <input
            id="ca-password"
            name="password"
            type="text"
            minLength={8}
            autoComplete="new-password"
            placeholder="Leave blank to auto-generate and email"
          />
        </div>
      )}
      {user && (
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={user.active} />
          Account active (unticked = paused / cannot sign in)
        </label>
      )}
      <div className="actions">
        <Submit>{user ? 'Save changes' : 'Create admin'} →</Submit>
        {inModal ? (
          <DialogCancel />
        ) : (
          <Link className="btn secondary" href="/main-admin">
            Cancel
          </Link>
        )}
      </div>
    </ActionForm>
  );
}
