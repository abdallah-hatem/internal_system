import { useTranslations } from 'next-intl';
import { SHOP_NO_CASH_MONTHS, SHOP_NO_CASH_REFUSALS, type OfficeShopOrder } from '@/shared-contract/shop';
import { ChevronRight, AlertTriangle } from '@/components/ui/icons';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

type Past = NonNullable<OfficeShopOrder['phonePast']>;
const KINDS = ['delivered', 'refused', 'excused', 'returned', 'cancelled', 'expired', 'open'] as const satisfies readonly (keyof Past)[];
const others = (past: Past) => KINDS.reduce((n, k) => n + past[k], 0);

/**
 * What this phone ordered before (§24, 2026-12-27), under it on the order's page: pressing it lists those orders. Amber
 * from the first parcel turned away at the door; faulty, our mistake or lost is said apart and warns of nothing.
 */
export function PhonePast({ past, onShow }: { past: OfficeShopOrder['phonePast']; onShow: () => void }) {
  const t = useTranslations('onlineOrders.phonePast');
  const { formatNumber } = useNumberFormat();
  if (!past) return null;
  if (others(past) === 0 && !past.noCash) {
    return (
      <p data-testid="phone-past" className="text-xs text-muted-foreground">
        {t('first')}
      </p>
    );
  }
  const warns = past.refused > 0 || past.noCash;
  return (
    <button
      type="button"
      data-testid="phone-past"
      data-warns={warns}
      onClick={onShow}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        warns ? 'border-warning/40 bg-warning/15 hover:bg-warning/20' : 'border-border bg-muted/40 hover:bg-muted',
      )}
    >
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
          {warns && <AlertTriangle className="size-4 shrink-0 text-warning" />}
          {t('title')}
        </span>
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {KINDS.filter((k) => past[k] > 0).map((k) => (
            <span key={k} data-kind={k} className={cn(k === 'refused' && 'font-bold text-foreground')}>
              {t(k, { count: formatNumber(past[k]) })}
            </span>
          ))}
        </span>
        {past.noCash && (
          <span className="block text-xs text-foreground">
            {t('noCash', { count: SHOP_NO_CASH_REFUSALS, shown: formatNumber(SHOP_NO_CASH_REFUSALS), months: formatNumber(SHOP_NO_CASH_MONTHS) })}
          </span>
        )}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
    </button>
  );
}

/** The same on a row of the list, in a word: turned away before, or only how many others there are. */
export function PhonePastMark({ past }: { past: OfficeShopOrder['phonePast'] }) {
  const t = useTranslations('onlineOrders.phonePast');
  const { formatNumber } = useNumberFormat();
  if (!past || others(past) === 0) return null;
  const refused = past.refused > 0;
  return (
    <span
      data-testid="phone-past-mark"
      data-warns={refused}
      className={cn(
        'mt-0.5 inline-flex items-center gap-1 text-xs',
        refused ? 'rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning' : 'text-muted-foreground',
      )}
    >
      {refused && <AlertTriangle className="size-3.5 shrink-0" />}
      {refused ? t('markRefused', { count: formatNumber(past.refused) }) : t('markOthers', { count: formatNumber(others(past)) })}
    </span>
  );
}
