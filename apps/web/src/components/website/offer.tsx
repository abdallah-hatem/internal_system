'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Edit, Loader2, Tag, X } from '@/components/ui/icons';
import { MoneyInput } from '@/components/ui/money-input';
import { formatNumber } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { CMS_INPUT } from './cms-field';

export interface OfferPrices {
  oldPriceEgp: string | null;
  priceEgp: string;
}

const figure = (amount: string) => formatNumber(Number(amount), { maximumFractionDigits: 2 });

/**
 * A product's offer (§24, owner 2026-12-27): the old price, crossed out on the store, and the new one, which is the
 * price it sells at. No old price, no offer.
 */
export function Offer({ name, price, old, live, pending, onSave }: {
  name: string;
  price: string | null;
  old: string | null;
  /** The store shows it: the old price is still above the price. */
  live: boolean;
  pending: boolean;
  onSave: (offer: OfferPrices) => void;
}) {
  const t = useTranslations('website.catalog.offer');
  const id = useId();
  const [draft, setDraft] = useState<{ old: string; price: string } | null>(null);
  const close = () => setDraft(null);
  const plain = (amount: string | null) => (amount ? String(Number(amount)) : '');

  if (!draft) return (
    <div>
      <button
        type="button"
        aria-label={t('edit', { name })}
        onClick={() => setDraft({ old: plain(old), price: plain(price) })}
        className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg bg-muted/60 px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Tag className="size-4 shrink-0" />
        <span className={cn('flex-1 truncate text-start', live && 'font-semibold text-foreground')}>
          {live ? t('on', { price: figure(price!), old: figure(old!) }) : t('none')}
        </span>
        <Edit className="size-4 shrink-0" />
      </button>
      {old && !live && (
        <p data-testid="cms-offer-over" className="mt-1.5 px-3 text-xs font-semibold text-warning">{t('over', { old: figure(old) })}</p>
      )}
    </div>
  );

  const now = Number(draft.price);
  const before = Number(draft.old);
  const notLower = !!draft.old && now > 0 && before <= now;
  const valid = now > 0 && !notLower;
  const changed = draft.old !== plain(old) || draft.price !== plain(price);
  const label = 'mb-1 block text-xs font-semibold text-muted-foreground';
  return (
    <form
      noValidate
      onKeyDown={(e) => { if (e.key === 'Escape' && !pending) close(); }}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && changed && !pending) onSave({ oldPriceEgp: draft.old || null, priceEgp: draft.price });
      }}
      className="rounded-lg bg-muted/60 p-3"
    >
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${id}-old`} className={label}>{t('old')}</label>
          <MoneyInput
            id={`${id}-old`} autoFocus disabled={pending} value={draft.old} maxLength={12}
            onChange={(v) => setDraft((d) => d && { ...d, old: v })}
            placeholder={t('oldPlaceholder')} aria-invalid={notLower || undefined}
            className={cn(CMS_INPUT, 'py-1.5 text-sm')}
          />
        </div>
        <div>
          <label htmlFor={`${id}-new`} className={label}>{t('new')}</label>
          <MoneyInput
            id={`${id}-new`} disabled={pending} value={draft.price} maxLength={12}
            onChange={(v) => setDraft((d) => d && { ...d, price: v })}
            placeholder={t('newPlaceholder')} aria-invalid={!valid || undefined}
            className={cn(CMS_INPUT, 'py-1.5 text-sm')}
          />
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <p className={cn('flex-1 text-xs', valid ? 'text-muted-foreground' : 'text-destructive')}>
          {notLower ? t('notLower') : valid ? t('hint') : t('needsPrice')}
        </p>
        <button type="button" aria-label={t('cancel')} disabled={pending} onClick={close} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-muted">
          <X className="size-4" />
        </button>
        <button
          type="submit"
          disabled={!valid || !changed || pending}
          aria-label={t('save')}
          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        </button>
      </div>
    </form>
  );
}
