'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LuCheck, LuChevronDown, LuChevronUp, LuListChecks } from 'react-icons/lu';
import { Progress } from '@/components/ui';

export function ReadinessRow({
  id,
  title,
  readiness,
  steps,
}: {
  id: number;
  title: string;
  readiness: number;
  steps: { label: string; done: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="readiness-row readiness-card">
      <div className="kv">
        <strong>{title}</strong>
        <div className="readiness-meta">
          <span className="muted small">
            {doneCount} of {steps.length} steps · <strong>{readiness}%</strong>
          </span>
          <button
            type="button"
            className="readiness-toggle"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            title={open ? 'Hide steps' : 'Show steps'}
          >
            <LuListChecks size={14} aria-hidden="true" />
            <span>Steps</span>
            {open ? <LuChevronUp size={14} aria-hidden="true" /> : <LuChevronDown size={14} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <Progress value={readiness} />
      {open && (
        <div className="readiness-steps">
          {steps.map((s, i) => (
            <Link key={s.label} href={`/campaigns/${id}/${i + 1}`} className={`readiness-step${s.done ? ' done' : ''}`}>
              <span className="readiness-step-icon" aria-hidden="true">
                {s.done ? <LuCheck size={13} strokeWidth={2.6} /> : i + 1}
              </span>
              <span className="readiness-step-label">{s.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
