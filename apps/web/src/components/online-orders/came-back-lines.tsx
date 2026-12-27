'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { OfficeShopOrder, ShopReturnCondition, ShopReturnLine } from '@/shared-contract/shop';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { QtyHeading, QtyList, QtyStepper } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { localName } from '@/lib/localized-name';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/**
 * What came back of an online order, and in what condition (§24, 2026-12-27):
 * asked the same way by Return and by Refused at the door. A single unit is one
 * tap; of several, how many came back good, damaged and lost, since one line
 * can come back in more than one condition.
 */
type Out = NonNullable<OfficeShopOrder['returnable']>['lines'][number];
type Counts = Record<ShopReturnCondition, string>;

export const CONDITIONS: readonly ShopReturnCondition[] = ['GOOD', 'DAMAGED', 'LOST'];
const NOTHING: Counts = { GOOD: '', DAMAGED: '', LOST: '' };
const all = (condition: ShopReturnCondition, out: number): Counts => ({ ...NOTHING, [condition]: String(out) });
/** The radio of a single unit that did not come back. */
const STAYS = 'STAYS';

/** Whole units only, as an order sells them; null when it is no count at all. */
const count = (text: string): number | null => {
  const s = text.trim();
  return s === '' ? 0 : /^\d{1,7}$/.test(s) ? Number(s) : null;
};

export function useCameBack(
  out: readonly Out[],
  {
    whole,
    good,
  }: {
    /** It is still with the courier: every unit has to be accounted for. */
    whole: boolean;
    /** What nobody has touched yet reads as all of it back, good. */
    good: boolean;
  },
) {
  const [edits, setEdits] = useState<Record<string, Counts>>({});
  const rows = out.map((line) => {
    const text = edits[line.saleItemId] ?? (good ? all('GOOD', line.out) : NOTHING);
    const counts = CONDITIONS.map((condition) => ({ condition, text: text[condition], qty: count(text[condition]) }));
    const back = counts.reduce((sum, c) => sum + (c.qty ?? 0), 0);
    return {
      line,
      counts,
      back,
      left: line.out - back,
      valid: counts.every((c) => c.qty !== null) && back <= line.out,
    };
  });
  const lines: ShopReturnLine[] = rows.flatMap(({ line, counts }) =>
    counts.flatMap(({ condition, qty }) => (qty ? [{ saleItemId: line.saleItemId, qty, condition }] : [])),
  );
  const valid = rows.every((r) => r.valid);
  return {
    rows,
    lines,
    valid,
    /** Every unit that has to be answered for is. */
    complete: valid && rows.every((r) => !whole || r.left === 0),
    /** The courier lost the whole parcel: nobody at the door was asked for anything. */
    allLost: valid && rows.length > 0 && rows.every((r) => r.left === 0) && lines.every((l) => l.condition === 'LOST'),
    whole,
    set: (id: string, counts: Counts) => setEdits((was) => ({ ...was, [id]: counts })),
    allGood: () => setEdits(Object.fromEntries(out.map((l) => [l.saleItemId, all('GOOD', l.out)]))),
  };
}

export type CameBack = ReturnType<typeof useCameBack>;

export function CameBackLines({ value, disabled }: { value: CameBack; disabled?: boolean }) {
  const t = useTranslations('onlineOrders.cameBack');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  const several = value.rows.length > 1 || value.rows.some((r) => r.line.out > 1);
  return (
    <div data-testid="came-back">
      <QtyHeading
        label={t('question')}
        action={several ? { label: t('allGood'), onClick: value.allGood, testId: 'came-back-all-good' } : undefined}
      />
      <QtyList>
        {value.rows.map(({ line, counts, left, valid }) => {
          const name = localName(line, locale);
          const set = (condition: ShopReturnCondition, text: string) =>
            value.set(line.saleItemId, { ...(Object.fromEntries(counts.map((c) => [c.condition, c.text])) as Counts), [condition]: text });
          const chosen = counts.find((c) => c.qty === 1)?.condition;
          return (
            <li key={line.saleItemId} data-testid="came-back-line" data-line={line.saleItemId} className="space-y-3 px-3.5 py-3">
              {line.out === 1 ? (
                <fieldset disabled={disabled} className="min-w-0">
                  <ChoiceCards
                    name={`condition-${line.saleItemId}`}
                    legend={<LatinText className="font-semibold [overflow-wrap:anywhere]">{name}</LatinText>}
                    options={[
                      ...(value.whole ? [] : [{ value: STAYS, label: t('stays') }]),
                      ...CONDITIONS.map((c) => ({ value: c, label: t(`condition.${c}`) })),
                    ]}
                    value={chosen ?? (value.whole ? '' : STAYS)}
                    onChange={(v) => value.set(line.saleItemId, v === STAYS ? NOTHING : all(v as ShopReturnCondition, 1))}
                    columns={value.whole ? 'grid-cols-3' : 'grid-cols-2'}
                    compact
                  />
                </fieldset>
              ) : (
                <>
                  <p className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                    <LatinText>{name}</LatinText>
                  </p>
                  <ul className="space-y-2">
                    {counts.map(({ condition, text, qty }) => {
                      const id = `came-back-${line.saleItemId}-${condition}`;
                      return (
                        <li key={condition} className="flex items-center justify-between gap-3">
                          <label htmlFor={id} className="min-w-0 text-sm text-foreground">
                            {t(`condition.${condition}`)}
                          </label>
                          <QtyStepper
                            id={id}
                            of={`${name} · ${t(`condition.${condition}`)}`}
                            value={text}
                            placeholder="0"
                            onChange={(v) => set(condition, v)}
                            max={(qty ?? 0) + Math.max(0, left)}
                            invalid={qty === null || !valid}
                            disabled={disabled}
                            inputProps={{ 'data-condition': condition, 'aria-describedby': `came-back-${line.saleItemId}-left` }}
                          />
                        </li>
                      );
                    })}
                  </ul>
                  <p
                    id={`came-back-${line.saleItemId}-left`}
                    data-testid="came-back-left"
                    className={cn('text-xs', !valid || (value.whole && left > 0) ? 'text-destructive' : 'text-muted-foreground')}
                  >
                    {!valid
                      ? t('tooMany', { out: formatNumber(line.out) })
                      : value.whole
                        ? t(left > 0 ? 'sayMore' : 'allSaid', { count: left })
                        : t('withBuyer', { count: left })}
                  </p>
                </>
              )}
            </li>
          );
        })}
      </QtyList>
      <p className="mt-2 text-xs text-muted-foreground">{t('rule')}</p>
    </div>
  );
}
