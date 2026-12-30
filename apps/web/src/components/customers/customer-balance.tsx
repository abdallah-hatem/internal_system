'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { GiveBackDialog, UndoGiveBackButton, UndoGiveBackDialog } from '@/components/customers/give-back-dialog';
import { isolateCodes } from '@/components/layout/isolate-codes';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { HandCoins, Wallet } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonGroup, SkeletonText } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import {
  paidFromBalance,
  toCents,
  useMoneyText,
  useRefreshMoney,
  type CustomerBalance,
  type DownPayment,
  type GivenBack,
} from '@/lib/customer-balance';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { cn } from '@/lib/utils';

/** Lines shown before "Show all": a customer of two years has dozens. */
const SHORT = 4;

/** A calendar day at noon UTC, so no browser timezone can move it a day. */
const noon = (day: string) => `${day}T12:00:00Z`;

const BUTTON =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-sm:flex-1 sm:min-h-9';

type Line = { day: string; key: string } & ({ came: DownPayment } | { went: GivenBack });

/** Money in and money handed back as one list, the newest day first; on one day, what went back is after what came. */
function linesOf(balance: CustomerBalance): Line[] {
  return [
    ...balance.givenBack.map((went) => ({
      day: went.givenOn,
      key: `went-${went.id}`,
      went,
    })),
    ...balance.downPayments.map((came) => ({
      day: came.receivedOn,
      key: `came-${came.paymentId}`,
      came,
    })),
  ].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/**
 * His money with us, on his page (BUSINESS_LOGIC §7c, owner 2026-12-30): a line
 * per down payment with what it was for and where it has gone since, each time
 * some was given back, and what can be done with it — pay what he owes, or
 * give it back. Nothing at all for a customer who never left money with us.
 */
export function CustomerMoney({
  customer,
  balance,
  loading,
  failed,
  onRetry,
}: {
  customer: { id: string; displayName: string };
  balance: CustomerBalance | null;
  /** Still on its way, and there is something to come. */
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
}) {
  const t = useTranslations('customerBalance');
  const canGiveBack = useCan('balance.giveBack');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<'use' | 'giveBack' | null>(null);
  const [undoing, setUndoing] = useState<GivenBack | null>(null);

  if (loading) {
    return (
      <SkeletonGroup>
        <div data-testid="customer-money-skeleton" className="flex justify-between gap-3 border-t border-border pt-3">
          <SkeletonText className="w-48" />
          <Skeleton className="h-5 w-28 rounded" />
        </div>
      </SkeletonGroup>
    );
  }
  if (failed && !balance) {
    return (
      <p
        role="alert"
        data-testid="customer-money-failed"
        className="flex flex-wrap items-center gap-x-2 text-sm text-destructive"
      >
        {t('loadFailed')}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 cursor-pointer font-semibold underline-offset-2 hover:underline sm:min-h-0"
          >
            {t('retry')}
          </button>
        )}
      </p>
    );
  }
  if (!balance) return null;
  const lines = linesOf(balance);
  const has = toCents(balance.balance) > 0;
  const canUse = has && toCents(balance.owes) > 0;
  if (lines.length === 0 && !has) return null;
  const shown = all ? lines : lines.slice(0, SHORT);

  return (
    <section data-testid="customer-money" aria-label={t('section')} className="space-y-3">
      <ul className="divide-y divide-border border-y border-border">
        {shown.map((line) =>
          'came' in line ? (
            <CameLine key={line.key} came={line.came} />
          ) : (
            <WentLine key={line.key} went={line.went} onUndo={canGiveBack ? () => setUndoing(line.went) : undefined} />
          ),
        )}
      </ul>
      {(lines.length > SHORT || canUse || (has && canGiveBack)) && (
        <div className="flex flex-wrap items-center gap-2">
          {canUse && (
            <button type="button" data-testid="use-balance" onClick={() => setOpen('use')} className={BUTTON}>
              <Wallet className="size-4" />
              {t('use')}
            </button>
          )}
          {has && canGiveBack && (
            <button type="button" data-testid="give-back" onClick={() => setOpen('giveBack')} className={BUTTON}>
              <HandCoins className="size-4" />
              {t('giveBack')}
            </button>
          )}
          {lines.length > SHORT && (
            <button
              type="button"
              data-testid="customer-money-all"
              aria-expanded={all}
              onClick={() => setAll((v) => !v)}
              className="min-h-11 cursor-pointer rounded-lg px-2 text-sm font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:ms-auto sm:min-h-9"
            >
              {all ? t('showLess') : t('showAll', { count: lines.length })}
            </button>
          )}
        </div>
      )}

      {open === 'use' && <UseBalanceDialog customer={customer} balance={balance} onClose={() => setOpen(null)} />}
      {open === 'giveBack' && <GiveBackDialog customer={customer} balance={balance.balance} onClose={() => setOpen(null)} />}
      {undoing && <UndoGiveBackDialog customer={customer} given={undoing} onClose={() => setUndoing(null)} />}
    </section>
  );
}

/** One line: what it was and its note at the start, how much at the end, and what became of it under them. */
function MoneyLine({
  testId,
  day,
  title,
  note,
  amount,
  tone,
  under,
  action,
}: {
  testId: string;
  day: string;
  title: string;
  note: string | null;
  amount: React.ReactNode;
  tone: string;
  under?: string[];
  action?: React.ReactNode;
}) {
  const { formatDate } = useDateFormat();
  return (
    <li data-testid={testId} className="py-2.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-foreground">
          <span className="text-muted-foreground tabular-nums">{formatDate(noon(day))}</span>{' '}
          <span className="font-semibold">{title}</span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          <span className={cn('font-bold whitespace-nowrap tabular-nums', tone)}>{amount}</span>
        </div>
      </div>
      {/* Across the whole row: beside the amount, a phone gave them half of it. */}
      {note && (
        // Its own text's direction: an Arabic note on an English page.
        <p dir="auto" data-testid="money-note" className="text-start text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
          “{note}”
        </p>
      )}
      {under && under.length > 0 && (
        <p data-testid="money-went" className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
          {isolateCodes(under.join(' · '))}
        </p>
      )}
    </li>
  );
}

function CameLine({ came }: { came: DownPayment }) {
  const t = useTranslations('customerBalance');
  const codeLabel = useCodeLabel();
  const moneyText = useMoneyText();
  const used = toCents(came.used);
  const givenBack = toCents(came.givenBack);
  const left = toCents(came.left);
  // Untouched, there is nothing to add to the amount beside it.
  const under =
    used > 0 || givenBack > 0
      ? [
          ...(used > 0
            ? [
                t('paidFor', {
                  amount: moneyText(used),
                  orders: came.orders.map((o) => o.orderNo).join(', '),
                }),
              ]
            : []),
          ...(givenBack > 0 ? [t('partGivenBack', { amount: moneyText(givenBack) })] : []),
          t('stillWithUs', { amount: moneyText(left) }),
        ]
      : [];
  return (
    <MoneyLine
      testId="down-payment-line"
      day={came.receivedOn}
      title={[t('downPayment'), came.method && codeLabel('paymentMethod', came.method)].filter(Boolean).join(' · ')}
      note={came.note}
      tone="text-success"
      amount={
        <bdi dir="ltr">
          +<Money value={came.amount} />
        </bdi>
      }
      under={under}
    />
  );
}

function WentLine({ went, onUndo }: { went: GivenBack; onUndo?: () => void }) {
  const t = useTranslations('customerBalance');
  const codeLabel = useCodeLabel();
  const undone = went.status === 'REVERSED';
  return (
    <MoneyLine
      testId="given-back-line"
      day={went.givenOn}
      title={[t('givenBackLine'), went.method && codeLabel('paymentMethod', went.method), undone && t('undone')]
        .filter(Boolean)
        .join(' · ')}
      note={went.note}
      tone={undone ? 'text-muted-foreground line-through' : 'text-foreground'}
      amount={
        <bdi dir="ltr">
          -<Money value={went.amount} />
        </bdi>
      }
      action={!undone && onUndo ? <UndoGiveBackButton onClick={onUndo} /> : undefined}
    />
  );
}

/** "Use his balance": pays what he already owes from it, oldest first. No cash moves; it was counted when he paid. */
function UseBalanceDialog({
  customer,
  balance,
  onClose,
}: {
  customer: { id: string; displayName: string };
  balance: CustomerBalance;
  onClose: () => void;
}) {
  const t = useTranslations('customerBalance');
  const toast = useToast();
  const moneyText = useMoneyText();
  const refreshMoney = useRefreshMoney();
  const { fromBalance, owes, left } = paidFromBalance(toCents(balance.owes), toCents(balance.balance));
  return (
    <ConfirmDialog
      title={t('useTitle')}
      subtitle={customer.displayName}
      destructive={false}
      cardProps={{ 'data-testid': 'use-balance-dialog' }}
      outcomes={[
        {
          kind: 'goes',
          what: t('useGoes', { amount: moneyText(fromBalance) }),
        },
        ...(owes > 0
          ? [
              {
                kind: 'stays' as const,
                what: t('useStillOwes', { amount: moneyText(owes) }),
              },
            ]
          : []),
        ...(left > 0
          ? [
              {
                kind: 'stays' as const,
                what: t('useStaysLeft', { amount: moneyText(left) }),
              },
            ]
          : []),
        { kind: 'stays', what: t('useNoCash') },
      ]}
      confirmLabel={t('useConfirm')}
      confirmTestId="use-balance-confirm"
      refusalTestId="use-balance-refusal"
      failed={t('useFailed')}
      onClose={onClose}
      onConfirm={async () => {
        const res = await api.post(`/customers/${customer.id}/balance/use`, {});
        refreshMoney();
        toast.success(t('usedToast', { amount: moneyText(toCents(res.data?.data?.used)) }));
        onClose();
      }}
    />
  );
}
