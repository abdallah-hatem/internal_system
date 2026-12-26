'use client';

import type { ShopStatButton } from '@sf/shared/shop-stats';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';

/** `name` says what it copies, for a screen reader; `full` shows it on a computer too, where there is room; `stat` counts it (§25). */
export function CopyButton({ value, name, full, stat }: { value: string; name: string; full?: boolean; stat?: ShopStatButton }) {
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
      data-stat={stat}
      aria-label={ok ? undefined : name}
      onClick={() => {
        void navigator.clipboard?.writeText(value).catch(() => undefined);
        setOk(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setOk(false), 1600);
      }}
    >
      <Icon name={ok ? 'check' : 'copy'} />
      <span aria-live="polite">
        {ok ? t('copied') : <><span className={full ? 'only-ph' : undefined}>{t('copy')}</span>{full && <span className="only-desk">{name}</span>}</>}
      </span>
    </button>
  );
}
