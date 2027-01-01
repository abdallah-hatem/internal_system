'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useDateFormat } from '@/lib/dates';
import { Button } from '@/components/ui/button';
import { Dialog, DialogCancel } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { CalendarClock, Edit, Plus } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { BillForm } from './bill-form';
import { PayBill } from './pay-bill';
import { showBills, useBills, useOpenBills, type Bill } from './bills';

/**
 * The repeating bills' windows, one at a time: the list, a bill's form, and
 * paying one (§9, owner 2027-01-01). What is open is in the address, so an
 * alert opens the bill it is about.
 */
export function BillWindows() {
  const { bill, list } = useOpenBills();
  if (bill) return <OpenBill key={bill} id={bill} />;
  return list ? <BillsList /> : null;
}

const closeBill = () => showBills('closeBill');

function OpenBill({ id }: { id: string }) {
  const t = useTranslations('bills');
  const tc = useTranslations('common');
  const { data, isPending, isError, refetch } = useBills();
  const bill = data?.find((b) => b.id === id);
  if (bill) return <PayBill bill={bill} onClose={closeBill} />;
  return (
    <Dialog
      size="sm"
      data-testid="bill-pay"
      title={isPending || isError ? t('payShort') : t('gone')}
      onClose={closeBill}
      footer={<DialogCancel onClick={closeBill} label={tc('close')} />}
    >
      {isPending ? (
        <SkeletonRegion>
          <Skeleton className="h-14 w-full" />
        </SkeletonRegion>
      ) : isError ? (
        <LoadFailed again={() => void refetch()} />
      ) : (
        <p className="text-sm text-muted-foreground">{t('goneHint')}</p>
      )}
    </Dialog>
  );
}

function LoadFailed({ again }: { again: () => void }) {
  const t = useTranslations('bills');
  const td = useTranslations('dashboard');
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
      {t('loadFailed')}
      <Button type="button" variant="outline" className="min-h-11 cursor-pointer bg-card" onClick={again}>
        {td('tryAgain')}
      </Button>
    </div>
  );
}

const ROW = 'flex items-center gap-3 py-3.5';

function BillsList() {
  const t = useTranslations('bills');
  const tc = useTranslations('common');
  const { formatDate } = useDateFormat();
  const { data, isPending, isError, refetch } = useBills();
  const [form, setForm] = useState<Bill | 'new' | null>(null);
  const bills = data ?? [];

  // One window at a time: closing the form comes back to the list.
  if (form) return <BillForm bill={form === 'new' ? undefined : form} onClose={() => setForm(null)} />;

  const close = () => showBills('closeAll');
  return (
    <Dialog
      data-testid="bills-list"
      title={t('title')}
      description={t('intro')}
      onClose={close}
      footer={
        <>
          <DialogCancel onClick={close} label={tc('close')} />
          <button
            type="button"
            data-testid="bill-add"
            onClick={() => setForm('new')}
            className="main-button inline-flex cursor-pointer items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus aria-hidden="true" className="size-4" />
            {t('add')}
          </button>
        </>
      }
    >
      {isPending ? (
        <SkeletonRegion className="divide-y divide-border">
          {repeat(2, (i) => (
            <div key={i} data-testid="skeleton-row" className={ROW}>
              <div className="min-w-0 flex-1">
                <SkeletonText className="w-1/3" />
                <SkeletonText size="xs" className="w-1/2" />
                <SkeletonText size="xs" className="w-1/3" />
              </div>
              <Skeleton className="h-11 w-24 sm:h-9" />
            </div>
          ))}
        </SkeletonRegion>
      ) : isError ? (
        <LoadFailed again={() => void refetch()} />
      ) : bills.length === 0 ? (
        <EmptyState size="compact" icon={CalendarClock} title={t('none')} description={t('noneHint')} />
      ) : (
        <ul className="divide-y divide-border">
          {bills.map((b) => (
            <li key={b.id} data-testid="bill-row" data-late={b.late || undefined} className={ROW}>
              <div className="min-w-0 flex-1">
                <LatinText truncate className="block text-sm font-semibold text-foreground">{b.name}</LatinText>
                <span className="block text-xs text-muted-foreground">
                  {t.rich(`each.${b.every}`, { amount: () => <Money value={b.amount} currency={b.currency} /> })}
                </span>
                <span className={cn('block text-xs', b.late ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                  {t(b.late ? 'wasDue' : 'next', { date: formatDate(b.nextDueOn) })}
                </span>
              </div>
              <button
                type="button"
                aria-label={t('editBill', { name: b.name })}
                data-testid="bill-edit"
                onClick={() => setForm(b)}
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9"
              >
                <Edit aria-hidden="true" className="size-4" />
              </button>
              <Button
                type="button"
                variant="outline"
                data-testid="bill-row-pay"
                aria-label={t('payTitle', { name: b.name })}
                onClick={() => showBills({ bill: b.id })}
                className="min-h-11 shrink-0 cursor-pointer bg-card sm:min-h-9"
              >
                {t('payRow')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
