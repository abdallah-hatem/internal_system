'use client';

import { useTranslations } from 'next-intl';
import { Money } from '@/components/ui/money';
import { useNumberFormat } from '@/lib/numbers';
import { useCostLineLabel } from '@/components/settlements/cost-label';
import type { CarriedCostLine } from '@/lib/stock-transfer';

/**
 * The costs a move of leftovers carries (§8, owner 2026-12-01: "it should also
 * show all these details so we know this was a part of cycle 1"): each of the
 * giving cycle's cost lines, its total there, the share, and the part carried,
 * then the total. One table for the Move form's preview and for both cycles'
 * transfer rows — the figures are always the server's.
 *
 * `share` is moved ÷ goods cost, shown to three places of a percent; every
 * line was worked out on the exact ratio, so a line × the shown percent can
 * differ from it by a piastre.
 */
export function CarriedCostsTable({
  lines,
  share,
  totalEgp,
  fromCode,
  compact = false,
}: {
  lines: CarriedCostLine[];
  /** moved ÷ goods cost, as a ratio (0.071021 = 7.102%). */
  share: number | null;
  totalEgp: string;
  /** The giving cycle, for the "Total on CYC-A" heading. */
  fromCode: string;
  /** In the Overview column, put the original total below the cost and show the shared ratio once. */
  compact?: boolean;
}) {
  const t = useTranslations('transfers');
  const label = useCostLineLabel();
  const { formatNumber } = useNumberFormat();
  const pct =
    share === null || !Number.isFinite(share)
      ? '—'
      : `${formatNumber(share * 100, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}%`;
  const gain = Number(totalEgp) < 0;
  const originalHeading = t('carriedTotalOn', { cycle: fromCode });
  const amountClass = compact ? 'px-2 py-2 text-end tabular-nums' : 'whitespace-nowrap px-3 py-2 text-end tabular-nums';

  return (
    <div data-testid="carried-costs" className="overflow-x-auto rounded-lg border border-border scrollbar-clean">
      <table className={compact ? 'w-full table-fixed text-xs' : 'w-full min-w-[28rem] text-sm'}>
        {compact && (
          <caption className="border-b border-border px-3 py-2 text-start font-medium">
            {t('carriedShare')} <bdi dir="ltr" className="font-bold tabular-nums">{pct}</bdi>
          </caption>
        )}
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              {t('carriedCost')}
              {compact && <span className="block">{originalHeading}</span>}
            </th>
            {!compact && (
              <>
                <th scope="col" className="px-3 py-2 text-end font-medium">{originalHeading}</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">{t('carriedShare')}</th>
              </>
            )}
            <th scope="col" className={compact ? 'w-2/5 px-2 py-2 text-end font-medium' : 'px-3 py-2 text-end font-medium'}>
              {t('carriedAmount')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lines.map((l, i) => {
            const original = l.totalEgp === null ? '—' : <Money value={l.totalEgp} />;
            return (
              <tr key={`${l.kind}-${l.category ?? ''}-${i}`} data-testid="carried-line" data-amount={l.carriedEgp}>
                <td className="px-3 py-2 text-foreground">
                  {label(l)}
                  {compact && <span className="block tabular-nums text-muted-foreground">{original}</span>}
                </td>
                {!compact && (
                  <>
                    <td className={`${amountClass} text-muted-foreground`}>{original}</td>
                    <td className={`${amountClass} text-muted-foreground`}>{pct}</td>
                  </>
                )}
                <td className={`${amountClass} text-foreground`}><Money value={l.carriedEgp} /></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-border">
          <tr>
            <th scope="row" colSpan={compact ? 1 : 3} className="px-3 py-2 text-start font-medium text-foreground">
              {gain ? t('carriedTotalGain') : t('carriedTotal')}
            </th>
            <td data-testid="carried-total" data-total={totalEgp} className={`${amountClass} font-semibold text-foreground`}>
              <Money value={totalEgp} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
