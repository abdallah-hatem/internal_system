'use client';

import { SHOP_MAX_QTY_PER_LINE } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';

/** − n + : never below 1, never above SHOP_MAX_QTY_PER_LINE. Less sits at the start of the line and more at the end, in both directions. */
export function QtyStepper({ value, onChange, size, label }: { value: number; onChange: (n: number) => void; size?: 'sm'; label: string }) {
  const t = useTranslations('product');
  return (
    <div className={size === 'sm' ? 'qty sm' : 'qty'} role="group" aria-label={label}>
      <button type="button" aria-label={t('qtyLess')} disabled={value <= 1} onClick={() => onChange(Math.max(1, value - 1))}>
        <Icon name="minus" weight="bold" />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label={t('qtyMore')} disabled={value >= SHOP_MAX_QTY_PER_LINE} onClick={() => onChange(Math.min(SHOP_MAX_QTY_PER_LINE, value + 1))}>
        <Icon name="plus" weight="bold" />
      </button>
    </div>
  );
}
