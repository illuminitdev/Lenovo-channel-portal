'use client';

import { useEffect, useState } from 'react';

/** Auto-dismisses redirect flash banners after 4 seconds and removes ?saved= from the URL. */
export function FlashBanner({ message }: { message: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const url = new URL(window.location.href);
    if (url.searchParams.has('saved')) {
      url.searchParams.delete('saved');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  if (!visible) return null;
  return (
    <p className="success banner" role="status">
      {message}
    </p>
  );
}
