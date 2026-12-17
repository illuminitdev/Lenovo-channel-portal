'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { CAMPAIGN_TYPES } from '@/lib/format';
import type { Kit } from '@/lib/types';

export function KitPicker({
  kits,
  defaultKitId,
  editable,
}: {
  kits: Kit[];
  defaultKitId: number | string;
  editable: boolean;
}) {
  const [selectedId, setSelectedId] = useState(String(defaultKitId ?? ''));
  const lastAutoTitle = useRef('');
  const lastAutoObjective = useRef('');

  const selected = kits.find((k) => String(k.id) === selectedId) ?? null;

  const handleChange = (nextId: string) => {
    setSelectedId(nextId);
    if (!editable) return;
    const kit = kits.find((k) => String(k.id) === nextId);

    const titleEl = document.getElementById('f-title') as HTMLInputElement | null;
    if (!kit) {
      if (titleEl && titleEl.value === lastAutoTitle.current) {
        titleEl.value = '';
        lastAutoTitle.current = '';
      }
      const objEl = document.getElementById('f-objective') as HTMLTextAreaElement | null;
      if (objEl && objEl.value === lastAutoObjective.current) {
        objEl.value = '';
        lastAutoObjective.current = '';
      }
      return;
    }

    if (titleEl && (!titleEl.value.trim() || titleEl.value === lastAutoTitle.current)) {
      titleEl.value = kit.title;
      lastAutoTitle.current = kit.title;
    }

    const typeEl = document.getElementById('f-type') as HTMLSelectElement | null;
    if (typeEl && CAMPAIGN_TYPES.includes(kit.type as (typeof CAMPAIGN_TYPES)[number])) {
      typeEl.value = kit.type;
    }

    const objEl = document.getElementById('f-objective') as HTMLTextAreaElement | null;
    if (objEl && (!objEl.value.trim() || objEl.value === lastAutoObjective.current)) {
      const nextObj = `${kit.description} Target audience: ${kit.audience}.`;
      objEl.value = nextObj;
      lastAutoObjective.current = nextObj;
    }
  };

  return (
    <>
      <div className="field">
        <label htmlFor="f-kit">Campaign kit</label>
        <select id="f-kit" name="kitId" value={selectedId} onChange={(e) => handleChange(e.target.value)}>
          <option value="">No kit / own activity</option>
          {kits.map((k) => (
            <option key={k.id} value={k.id}>
              {k.title}
            </option>
          ))}
        </select>
      </div>
      {selected && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            margin: '-4px 0 14px',
            padding: '10px 14px',
            borderRadius: 'var(--radius)',
            background: '#f5f5f7',
            borderLeft: '3px solid var(--brand)',
            fontSize: 13,
            lineHeight: 1.45,
          }}
        >
          <div>
            <strong>
              {selected.type} · {selected.channel}
            </strong>
            <div className="muted small">
              Audience: {selected.audience} · Prep: {selected.prepTime}
            </div>
          </div>
          <Link href={`/library/${selected.slug}`} target="_blank" style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
            Open kit ↗
          </Link>
        </div>
      )}
    </>
  );
}
