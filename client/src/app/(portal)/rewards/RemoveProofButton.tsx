'use client';

import { useState, useTransition } from 'react';
import { LuX } from 'react-icons/lu';
import { removePointsProof } from '@/lib/actions';

export function RemoveProofButton({ entryId }: { entryId: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  return (
    <>
      <button
        type="button"
        className="textbutton muted"
        disabled={pending}
        title="Remove proof file"
        aria-label="Remove proof file"
        style={{ display: 'inline-flex', alignItems: 'center', padding: 2 }}
        onClick={() => {
          if (!window.confirm('Remove this proof file?')) return;
          setError(undefined);
          start(async () => {
            const res = await removePointsProof(entryId, {});
            if (res.error) setError(res.error);
          });
        }}
      >
        <LuX size={15} />
      </button>
      {error && <span className="err small">{error}</span>}
    </>
  );
}
