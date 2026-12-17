'use client';

import type { ReactNode } from 'react';
import { Icon } from './icons';

/** A file picker drawn as a drop area. The real <input type="file"> covers it, so tap, keyboard and drag all work. */
export function FileDrop({ id, accept, onPick, title, hint, invalid, describedBy }: { id: string; accept: string; onPick: (f: File | null) => void; title: ReactNode; hint: ReactNode; invalid?: boolean; describedBy?: string }) {
  return (
    <label className={invalid ? 'drop border-red!' : 'drop'} htmlFor={id}>
      <input
        id={id}
        type="file"
        accept={accept}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          onPick(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
      <Icon name="image" />
      <b>{title}</b>
      <span>{hint}</span>
    </label>
  );
}
