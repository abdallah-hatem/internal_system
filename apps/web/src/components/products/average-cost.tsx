'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { useMoneyText } from '../sales/below-cost';

/** What a unit costs on average, as the API worked it out (common/default-price.ts); absent for an investor. */
export interface AverageCost {
  amountEgp: string;
  /** Over the units on the shelf, or the last batch's when none are left. */
  basis: 'SHELF' | 'LAST';
  cycles: number;
}

/** "Average cost 883.33 EGP" on a product's card (owner 2026-12-30). */
export function AverageCostLine({ cost, className }: { cost: AverageCost | null | undefined; className?: string }) {
  const t = useTranslations('products.cost');
  const money = useMoneyText();
  if (cost === undefined) return null;
  return (
    <p data-testid="average-cost" className={cn('text-xs text-muted-foreground', className)}>
      {cost ? (
        <>
          {t(cost.basis)} <span className="font-bold tabular-nums text-foreground">{money(cost.amountEgp)}</span>
        </>
      ) : t('none')}
    </p>
  );
}

/** Under a price being set: the cost, and what one unit sold at that price makes or loses. */
export function ProfitPerPiece({ cost, price, className }: {
  cost: AverageCost | null | undefined;
  /** In pounds; nothing is said about the profit until it is above zero. */
  price: string | number | null | undefined;
  className?: string;
}) {
  const t = useTranslations('products.cost');
  const money = useMoneyText();
  if (!cost) return null;
  const profit = Math.round(Number(price) * 100) - Math.round(Number(cost.amountEgp) * 100);
  const amount = money((Math.abs(profit) / 100).toFixed(2));
  return (
    <span data-testid="profit-per-piece" className={cn('flex flex-wrap gap-x-2 text-xs text-muted-foreground', className)}>
      <span>
        {t(cost.basis)} <span className="font-bold tabular-nums text-foreground">{money(cost.amountEgp)}</span>
      </span>
      {Number(price) > 0 && (
        <span className={cn('font-bold', profit > 0 ? 'text-success' : 'text-destructive')}>
          {profit > 0 ? t('make', { amount }) : profit < 0 ? t('lose', { amount }) : t('even')}
        </span>
      )}
    </span>
  );
}
