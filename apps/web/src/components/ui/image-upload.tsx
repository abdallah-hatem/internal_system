'use client';

import { useRef } from 'react';
import { Button } from './button';

export function ImageUpload({ label, onFile }: { label: string; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <Button type="button" variant="outline" className="w-full border-dashed" onClick={() => input.current?.click()}>
        {label}
      </Button>
    </>
  );
}
