'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { FooterTotal, QtyHeading, QtyList, QtyRow } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { QtyField } from '@/components/ui/popup-parts';
import { useNumberFormat } from '@/lib/numbers';
import { countOver, sumCounts } from './shipment-model';

export interface CountRow {
  /** The order line, or the delivery's line. */
  id: string;
  name: string;
  /** Under the name: how many there are ("40 waiting to leave"). */
  hint: ReactNode;
  /** As typed. */
  value: string;
  /** How many there are. The buttons stop there; typing past it is said, and left to the server to refuse. */
  max: number;
}

/**
 * The products a shipment pop-up counts, each between − and +: what left, what
 * arrived, what is lost. One definition, so the five pop-ups that count goods
 * read alike and say "more than there are" alike.
 *
 * `prefix` is the field's test id, and its element id with the line after it.
 */
export function ProductCounts({
  rows,
  prefix,
  onType,
}: {
  rows: CountRow[];
  prefix: 'departure-qty' | 'delivery-qty' | 'lost-qty' | 'missing-qty' | 'arrival-qty';
  onType: (id: string, value: string) => void;
}) {
  const t = useTranslations('shipment');
  const { formatNumber } = useNumberFormat();
  return (
    <QtyList>
      {rows.map((row) => {
        const over = countOver(row.value, row.max);
        return (
          <QtyRow
            key={row.id}
            htmlFor={`${prefix}-${row.id}`}
            name={<LatinText>{row.name}</LatinText>}
            hint={
              <>
                {row.hint}
                {over > 0 && (
                  <>
                    {' · '}
                    <span data-testid="count-over" className="font-medium text-destructive">
                      {t('moreThanThere', { count: formatNumber(over, { maximumFractionDigits: 3 }) })}
                    </span>
                  </>
                )}
              </>
            }
          >
            <QtyField
              id={`${prefix}-${row.id}`}
              of={row.name}
              value={row.value}
              onChange={(value) => onType(row.id, value)}
              max={row.max}
              invalid={over > 0}
              placeholder="0"
              inputProps={{ 'data-testid': prefix, 'data-line': row.id }}
            />
          </QtyRow>
        );
      })}
    </QtyList>
  );
}

/** The heading over the counts: "Clear" while anything is counted, "All of them" once nothing is. */
export function CountsHeading({
  label,
  rows,
  onType,
}: {
  label: string;
  rows: CountRow[];
  onType: (id: string, value: string) => void;
}) {
  const t = useTranslations('shipment');
  const none = rows.every((r) => sumCounts([r.value]) === 0);
  return (
    <QtyHeading
      label={label}
      action={{
        label: none ? t('takeAllCounts') : t('clearCounts'),
        testId: 'counts-action',
        onClick: () => rows.forEach((r) => onType(r.id, none ? String(r.max) : '0')),
      }}
    />
  );
}

/** The footer's "180 of 200", with what it means under it. */
export function CountsTotal({
  rows,
  hint,
}: {
  rows: CountRow[];
  /** `rest`: something is left behind. */
  hint: (rest: boolean) => string;
}) {
  const t = useTranslations('shipment');
  const { formatNumber } = useNumberFormat();
  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const total = sumCounts(rows.map((r) => String(r.max))) ?? 0;
  const counted = sumCounts(rows.map((r) => r.value));
  if (rows.length === 0) return null;
  return (
    <FooterTotal
      testId="counts-total"
      value={t('countOf', { count: counted === null ? '—' : n(counted), total: n(total) })}
      hint={hint(counted === null || counted < total)}
    />
  );
}
