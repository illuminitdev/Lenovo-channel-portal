'use client';

import { useEffect } from 'react';

const INTERACTIVE = 'a, button, input, select, textarea, label, [role="button"], dialog';

/**
 * Makes any table row with a single primary action (link or button) in its last cell
 * clickable anywhere on the row across Partner, Reviewer, and Admin portals.
 */
export function TableRowLinks() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.closest(INTERACTIVE)) return;
      if (window.getSelection()?.toString()) return;

      const row = target.closest('.tablewrap tbody tr');
      if (!row) return;
      const lastCell = row.querySelector('td:last-child');
      if (!lastCell) return;

      const links = Array.from(lastCell.querySelectorAll<HTMLElement>('a[href]'));
      if (links.length === 1) {
        links[0].click();
        return;
      }

      const actions = Array.from(lastCell.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)'));
      if (actions.length !== 1) return;

      actions[0].click();
    };

    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  return null;
}
