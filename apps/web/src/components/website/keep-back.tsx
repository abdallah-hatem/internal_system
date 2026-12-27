'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Edit, Loader2, Package, X } from '@/components/ui/icons';
import { formatNumber } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { CMS_INPUT } from './cms-field';

/** The API's most (KEEP_BACK_INVALID). */
const MOST = 100_000;

/**
 * Units of one product the online store never sells, kept for merchants (§24, owner 2026-12-27). Under it, what that
 * leaves the store, so "why does it say sold out?" is answered where the number is set.
 */
export function KeepBack({ name, kept, onShelf, canSell, pending, onSave }: {
  name: string;
  kept: number;
  onShelf: number;
  canSell: number;
  pending: boolean;
  onSave: (units: number) => void;
}) {
  const t = useTranslations('website.catalog.keepBack');
  const [draft, setDraft] = useState<string | null>(null);
  const units = draft?.trim() ?? '';
  const valid = /^\d+$/.test(units) && Number(units) <= MOST;
  const changed = valid && Number(units) !== kept;
  const close = () => setDraft(null);

  return (
    <div>
      {draft === null ? (
        <button
          type="button"
          aria-label={t('edit', { name })}
          onClick={() => setDraft(String(kept))}
          className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg bg-muted/60 px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Package className="size-4 shrink-0" />
          <span className={cn('flex-1 truncate text-start', kept > 0 && 'font-semibold text-foreground')}>
            {kept > 0 ? t('kept', { n: formatNumber(kept) }) : t('none')}
          </span>
          <Edit className="size-4 shrink-0" />
        </button>
      ) : (
        <form
          noValidate
          onKeyDown={(e) => { if (e.key === 'Escape' && !pending) close(); }}
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && !pending) onSave(Number(units));
          }}
          className="flex min-w-0 items-start gap-1.5"
        >
          <div className="min-w-0 flex-1">
            <input
              autoFocus
              onFocus={(e) => e.target.select()}
              disabled={pending}
              value={draft}
              inputMode="numeric"
              placeholder={t('placeholder')}
              dir="ltr"
              onChange={(e) => setDraft(e.target.value)}
              aria-label={t('field', { name })}
              aria-invalid={!valid || undefined}
              className={cn(CMS_INPUT, 'py-1.5 text-sm')}
            />
            <p className={cn('mt-1 text-xs', valid ? 'text-muted-foreground' : 'text-destructive')}>{valid ? t('hint') : t('invalid', { max: formatNumber(MOST) })}</p>
          </div>
          <button type="button" aria-label={t('cancel')} disabled={pending} onClick={close} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-muted">
            <X className="size-4" />
          </button>
          <button
            type="submit"
            disabled={!changed || pending}
            aria-label={t('save')}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          </button>
        </form>
      )}
      {kept > 0 && (
        <p data-testid="cms-keep-back-left" className={cn('mt-1.5 px-3 text-xs', canSell > 0 ? 'text-muted-foreground' : 'font-semibold text-warning')}>
          {canSell > 0 ? t('left', { shelf: formatNumber(onShelf), n: formatNumber(canSell) }) : t('noneLeft', { shelf: formatNumber(onShelf) })}
        </p>
      )}
    </div>
  );
}
