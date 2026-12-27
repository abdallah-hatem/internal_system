'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { EGYPT_GOVERNORATES } from '@/shared-contract/shop';
import { MoneyInput } from '@/components/ui/money-input';
import { useNumberFormat } from '@/lib/numbers';
import type { FeeRow, FieldError } from '@/lib/shop-settings-form';
import { cn } from '@/lib/utils';
import { CMS_INPUT, SwitchTrack } from './cms-field';

/**
 * The delivery fee for each of Egypt's 27 governorates, each switched on or
 * off — off means checkout will not offer it — with "Set all" for the common
 * case of one flat fee to start with (plan §5, OPEN: per governorate or flat).
 */
export function GovernorateFees({
  fees,
  errors,
  onChange,
  onSetAll,
  onAllEnabled,
}: {
  fees: FeeRow[];
  errors: Record<string, FieldError>;
  onChange: (row: FeeRow) => void;
  onSetAll: (fee: string) => void;
  onAllEnabled: (enabled: boolean) => void;
}) {
  const t = useTranslations('shopSettings');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  const [allFee, setAllFee] = useState('');
  const allId = useId();
  const names = new Map(EGYPT_GOVERNORATES.map((g) => [g.code, locale === 'ar' ? g.ar : g.en]));
  const served = fees.filter((f) => f.enabled).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/40 p-3">
        <div className="min-w-0 flex-1 basis-40">
          <label htmlFor={allId} className="mb-1 block text-xs font-semibold text-muted-foreground">
            {t('setAllFee')}
          </label>
          <MoneyInput
            id={allId}
            value={allFee}
            onChange={setAllFee}
            placeholder={t('ph.fee')}
            className={CMS_INPUT}
          />
        </div>
        <button
          type="button"
          data-testid="set-all-fees"
          disabled={allFee.trim() === ''}
          onClick={() => onSetAll(allFee)}
          className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
        >
          {t('setAllApply')}
        </button>
        <button
          type="button"
          onClick={() => onAllEnabled(true)}
          className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted sm:min-h-10"
        >
          {t('allOn')}
        </button>
        <button
          type="button"
          onClick={() => onAllEnabled(false)}
          className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted sm:min-h-10"
        >
          {t('allOff')}
        </button>
      </div>

      <p data-testid="served-count" className="text-xs font-medium text-muted-foreground">
        {t('servedCount', { count: formatNumber(served), total: formatNumber(fees.length) })}
      </p>

      <ul className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
        {fees.map((row) => {
          const name = names.get(row.governorate) ?? row.governorate;
          const error = errors[`fees.${row.governorate}`];
          return (
            <li
              key={row.governorate}
              data-testid="fee-row"
              data-governorate={row.governorate}
              className={cn(
                'flex items-center gap-3 rounded-lg border px-3 py-1',
                row.enabled ? 'border-border bg-muted/40' : 'border-dashed border-border',
                error && 'border-destructive',
              )}
            >
              <span title={name} className={cn('min-w-0 flex-1 truncate text-sm font-medium', !row.enabled && 'text-muted-foreground')}>
                {name}
              </span>
              <div className="w-24 shrink-0">
                <MoneyInput
                  value={row.feeEgp}
                  onChange={(v) => onChange({ ...row, feeEgp: v })}
                  aria-label={t('feeFor', { name })}
                  aria-invalid={error ? true : undefined}
                  placeholder={t('ph.fee')}
                  className={cn(CMS_INPUT, 'py-1.5 tabular-nums')}
                />
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={row.enabled}
                aria-label={t('deliverTo', { name })}
                onClick={() => onChange({ ...row, enabled: !row.enabled })}
                className="-me-1 flex min-h-11 shrink-0 cursor-pointer items-center rounded-lg px-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <SwitchTrack on={row.enabled} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
