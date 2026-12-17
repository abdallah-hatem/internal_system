'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const t = useTranslations('common');
  const [ok, setOk] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <button
      type="button"
      className={ok ? 'copy ok' : 'copy'}
      onClick={() => {
        void navigator.clipboard?.writeText(value).catch(() => undefined);
        setOk(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setOk(false), 1600);
      }}
    >
      <Icon name={ok ? 'check' : 'copy'} />
      <span aria-live="polite">{ok ? t('copied') : (label ?? t('copy'))}</span>
    </button>
  );
}
