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
}: {
  lines: CarriedCostLine[];
  /** moved ÷ goods cost, as a ratio (0.071021 = 7.102%). */
  share: number | null;
  totalEgp: string;
  /** The giving cycle, for the "Total on CYC-A" heading. */
  fromCode: string;
}) {
  const t = useTranslations('transfers');
  const label = useCostLineLabel();
  const { formatNumber } = useNumberFormat();
  const pct =
    share === null || !Number.isFinite(share)
      ? '—'
      : `${formatNumber(share * 100, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}%`;
  const gain = Number(totalEgp) < 0;

  return (
    <div data-testid="carried-costs" className="overflow-x-auto rounded-lg border border-border scrollbar-clean">
      <table className="w-full min-w-[28rem] text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">{t('carriedCost')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              {t('carriedTotalOn', { cycle: fromCode })}
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t('carriedShare')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t('carriedAmount')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lines.map((l, i) => (
            <tr key={`${l.kind}-${l.category ?? ''}-${i}`} data-testid="carried-line" data-amount={l.carriedEgp}>
              <td className="px-3 py-2 text-foreground">{label({ kind: l.kind, category: l.category })}</td>
              <td className="whitespace-nowrap px-3 py-2 text-end tabular-nums text-muted-foreground">
                {l.totalEgp === null ? '—' : <Money value={l.totalEgp} />}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-end tabular-nums text-muted-foreground">{pct}</td>
              <td className="whitespace-nowrap px-3 py-2 text-end tabular-nums text-foreground">
                <Money value={l.carriedEgp} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-border">
          <tr>
            <th scope="row" colSpan={3} className="px-3 py-2 text-start font-medium text-foreground">
              {gain ? t('carriedTotalGain') : t('carriedTotal')}
            </th>
            <td data-testid="carried-total" data-total={totalEgp} className="whitespace-nowrap px-3 py-2 text-end font-semibold tabular-nums text-foreground">
              <Money value={totalEgp} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
