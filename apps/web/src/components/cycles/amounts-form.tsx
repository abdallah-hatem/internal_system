'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { EffectBar, EffectPanel, QtyList } from '@/components/ui/form-parts';
import { MoneyInput } from '@/components/ui/money-input';
import { Money } from '@/components/ui/money';
import { popupInputClass } from '@/components/ui/popup-fields';
import { cn } from '@/lib/utils';
import { useNumberFormat } from '@/lib/numbers';
import { useDialogSend } from '@/lib/use-dialog-send';
import {
  amountFromPct,
  balanceLastPartner,
  pctFromAmount,
  pctTotal,
  splitAcrossPartners,
  type PartnerShareRow,
} from '@/lib/funding-split';

/**
 * Each participant's contribution, typed by hand (the Funding card's Enter
 * amounts, 2026-10-18; a pop-up of its own since 2026-10-26).
 *
 * Any split, not only equal (owner 2026-10-19: "it does not have to be
 * equally maybe 30,30,40"). Each core partner's row has an amount and a
 * percentage of what the partners fund — the cost to fund less investors'
 * money, as Split equally takes it — kept in step: type 30 in % and the
 * amount fills; type an amount and the % follows. When the percentages come
 * to exactly 100 the last partner absorbs the rounding (`balanceLastPartner`),
 * so the amounts sum to the cost exactly. A line under the rows says what is
 * entered against the cost to fund, and when the % do not make 100.
 *
 * Starts from what is recorded, once: the rows are this form's own state, so
 * a refetch of the cycle underneath never overwrites what was typed. Save
 * hands back every amount; the page writes only what changed.
 */

export interface AmountsParticipant {
  id: string;
  participantType: string;
  contributionAmount: unknown;
}

const num = (v: unknown) => Number(v ?? 0);
const recorded = (p: AmountsParticipant) =>
  num(p.contributionAmount) ? num(p.contributionAmount).toFixed(2) : '';

export function AmountsDialog<P extends AmountsParticipant>({
  code,
  participants,
  toFund,
  start,
  hint,
  nameOf,
  roleOf,
  onClose,
  onSubmit,
}: {
  /** The cycle's code, under the title. */
  code: string;
  participants: P[];
  /** The server's cost to fund (`toFundEgp`): what the participants fund between them. */
  toFund: number;
  /** Amounts to open with instead of what is recorded, by participant (Even up); each can still be changed. */
  start?: Record<string, string>;
  /** A line above the rows. */
  hint?: string;
  nameOf: (p: P) => string;
  roleOf: (p: P) => string;
  onClose: () => void;
  /** Saves them and closes; what it throws is said in the pop-up. */
  onSubmit: (amounts: Record<string, string>) => Promise<unknown>;
}) {
  const t = useTranslations('cycles');
  const tph = useTranslations('placeholders');
  const { formatNumber } = useNumberFormat();
  const tc = useTranslations('common');
  const { pending, refusal, send } = useDialogSend(t('amountsFailed'));

  const isPartner = (p: AmountsParticipant) => p.participantType === 'CORE_PARTNER';
  const partners = participants.filter(isPartner);
  const others = participants.filter((p) => !isPartner(p));

  // Investors' money is theirs; the partners' 100% is what is left of the cost.
  const [otherAmounts, setOtherAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(others.map((p) => [p.id, recorded(p)])),
  );
  const investors = others.reduce((s, p) => s + num(otherAmounts[p.id] || 0), 0);
  const base = Math.max(Math.round((toFund - investors) * 100), 0) / 100;

  const [rows, setRows] = useState<Record<string, PartnerShareRow>>(() =>
    Object.fromEntries(
      partners.map((p) => {
        const amount = start?.[p.id] ?? recorded(p);
        return [p.id, { amount, pct: pctFromAmount(base, amount), from: null }];
      }),
    ),
  );

  /** Apply one partner's edit, then let the last absorb the rounding when the % make 100. */
  const edit = (id: string, next: (row: PartnerShareRow) => PartnerShareRow | null) =>
    setRows((prev) => {
      const changed = next(prev[id]);
      if (!changed) return prev;
      const order = partners.map((p) => p.id);
      const merged = { ...prev, [id]: changed };
      const balanced = balanceLastPartner(order.map((k) => merged[k]), base);
      return Object.fromEntries(order.map((k, i) => [k, balanced[i]]));
    });

  // MoneyInput reports again on blur with the value it already has: only a
  // real change moves the other field, so tabbing through never re-derives.
  const typeAmount = (id: string, raw: string) =>
    edit(id, (row) =>
      raw === row.amount ? null : { amount: raw, pct: pctFromAmount(base, raw), from: 'amount' },
    );
  const typePct = (id: string, raw: string) =>
    edit(id, (row) =>
      raw === row.pct ? null : { pct: raw, amount: amountFromPct(base, raw), from: 'pct' },
    );

  const amounts: Record<string, string> = {
    ...otherAmounts,
    ...Object.fromEntries(partners.map((p) => [p.id, rows[p.id]?.amount ?? ''])),
  };
  const enteredCents = Object.values(amounts).reduce((s, a) => s + Math.round(num(a || 0) * 100), 0);
  const gapCents = Math.round(toFund * 100) - enteredCents;
  const pcts = partners.map((p) => rows[p.id]?.pct ?? '');
  const anyPct = pcts.some((p) => p.trim() !== '');
  const pctSum = pctTotal(pcts);

  // The example in an empty box is this partner's equal share, so it reads as
  // this cycle's figure rather than a generic one (1,250.00 beside 12.5%).
  const equal = splitAcrossPartners(base, 0, partners.length).shares;
  const equalPct = partners.length ? String(Math.round(10000 / partners.length) / 100) : '';
  const exampleAmount = (i: number) =>
    base > 0 && equal[i] !== undefined
      ? formatNumber(equal[i], { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : tph('money');

  const field = cn(popupInputClass, 'w-full');

  return (
    <Dialog
      title={t('fundingEnterAmounts')}
      subtitle={code}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'amounts-form' }}
      onSubmit={(e) => {
        e.preventDefault();
        void send(() => onSubmit(amounts));
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      {hint && <p data-testid="amounts-hint" className="text-sm text-muted-foreground">{hint}</p>}
      <QtyList>
        {participants.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
            <label htmlFor={`contribution-${p.id}`} className="min-w-[7rem] flex-1">
              <bdi className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{nameOf(p)}</bdi>
              <span className="block text-xs text-muted-foreground">{roleOf(p)}</span>
            </label>
            <span className="flex items-center gap-2 max-sm:w-full">
              <span className="w-36 max-sm:w-auto max-sm:flex-1">
                <MoneyInput
                  id={`contribution-${p.id}`}
                  data-field={`contribution-${p.id}`}
                  placeholder={isPartner(p) ? exampleAmount(partners.indexOf(p)) : tph('money')}
                  value={isPartner(p) ? rows[p.id]?.amount ?? '' : otherAmounts[p.id] ?? ''}
                  onChange={(raw) =>
                    isPartner(p)
                      ? typeAmount(p.id, raw)
                      : setOtherAmounts((prev) => (prev[p.id] === raw ? prev : { ...prev, [p.id]: raw }))
                  }
                  className={field}
                />
              </span>
              {isPartner(p) ? (
                <span className="inline-flex items-center gap-1">
                  <span className="w-20">
                    <MoneyInput
                      id={`pct-${p.id}`}
                      data-field={`pct-${p.id}`}
                      aria-label={t('amountsPctLabel', { name: nameOf(p) })}
                      placeholder={base > 0 ? equalPct : tph('percent')}
                      value={rows[p.id]?.pct ?? ''}
                      onChange={(raw) => typePct(p.id, raw)}
                      className={field}
                    />
                  </span>
                  <span className="w-3 text-xs text-muted-foreground" aria-hidden="true">%</span>
                </span>
              ) : (
                // Keeps the amounts in one column whether or not the row has a %.
                <span className="w-24" aria-hidden="true" />
              )}
            </span>
          </li>
        ))}
      </QtyList>

      <EffectPanel className="sm:min-h-0">
        <EffectBar
          parts={[{ value: enteredCents / 100, tone: gapCents === 0 ? 'good' : gapCents > 0 ? 'info' : 'bad' }]}
          total={toFund}
        />
        <p data-testid="amounts-total" className="text-muted-foreground">
          {t.rich('amountsTotal', {
            entered: () => <Money value={enteredCents / 100} className="font-semibold text-foreground" />,
            toFund: () => <Money value={toFund} className="font-semibold text-foreground" />,
          })}{' '}
          <span data-testid="amounts-gap" className={gapCents === 0 ? 'text-success' : gapCents > 0 ? 'text-warning' : 'text-destructive'}>
            {gapCents === 0
              ? t('amountsMatch')
              : gapCents > 0
                ? t.rich('amountsLeft', { amount: () => <Money value={gapCents / 100} /> })
                : t.rich('amountsOver', { amount: () => <Money value={-gapCents / 100} /> })}
          </span>
        </p>
        {anyPct && Math.round(pctSum * 100) !== 10000 && (
          <p data-testid="amounts-pct-warning" className="text-warning">
            {t('amountsPctNot100', { total: pctSum.toFixed(2) })}
          </p>
        )}
      </EffectPanel>
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
