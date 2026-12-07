'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { LuMenu, LuX } from 'react-icons/lu';

/** Mobile hamburger button that slides the sidebar drawer open/closed. */
export function MobileNavToggle() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close drawer automatically on route change
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const shell = document.querySelector('.shell');
    if (!shell) return;
    shell.classList.toggle('nav-open', open);
    return () => shell.classList.remove('nav-open');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="nav-toggle"
        aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <LuX size={20} aria-hidden="true" /> : <LuMenu size={20} aria-hidden="true" />}
      </button>
      {open && <div className="sidebar-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
    </>
  );
}
