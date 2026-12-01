'use client';

import { useTranslations } from 'next-intl';
import { useNumberFormat } from '@/lib/numbers';

/**
 * Under the Profit card's Expenses figure: how much of it is costs carried
 * in with leftovers from another cycle, or carried out with leftovers to one
 * (§8, owner 2026-12-01). Nothing at all when neither — the tile then reads
 * exactly as it did before costs could be carried.
 */
export function CarriedCostsNote({ inEgp, outEgp }: { inEgp?: number; outEgp?: number }) {
  const t = useTranslations('cycles');
  const { formatMoney } = useNumberFormat();
  const lines = [
    inEgp ? { key: 'in', text: t('profitCarriedIn', { amount: '⁦' + formatMoney(inEgp) + '⁩' }) } : null,
    outEgp ? { key: 'out', text: t('profitCarriedOut', { amount: '⁦' + formatMoney(outEgp) + '⁩' }) } : null,
  ].filter((l): l is { key: string; text: string } => l !== null);
  if (lines.length === 0) return null;
  return (
    <>
      {lines.map((l) => (
        <p key={l.key} data-testid={`cycle-profit-carried-${l.key}`} className="text-xs text-muted-foreground">
          {l.text}
        </p>
      ))}
    </>
  );
}
