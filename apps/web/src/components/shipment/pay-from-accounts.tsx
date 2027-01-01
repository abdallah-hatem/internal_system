'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { splitAcrossPartners } from '@/lib/funding-split';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { QtyList } from '@/components/ui/form-parts';
import { QUIET_BUTTON } from '@/components/cycles/money-person-card';
import type { AccountFunding } from '@/components/cycles/funding-card';

/**
 * Paying freight from partners' accounts (BUSINESS_LOGIC §2, owner
 * 2027-01-01: "is there a way to take the 1000 from our account equally so
 * maybe 2 or three accounts"). Who is ticked pays an equal part; the last one
 * carries the odd piastre, as the server splits it. Everyone this cycle can
 * draw money for starts ticked, until he changes it. What an account can give
 * and whether it covers its part is the server's to refuse; the rows say it
 * before he saves.
 */

/** The "Paid by" choice that is nobody's id. */
export const ACCOUNTS = 'accounts';

const num = (v: unknown) => Number(v ?? 0);
const cents = (v: number) => Math.round(v * 100) / 100;

export function useAccountsChoice(cycleId: string, egp: number | null) {
  const canRead = useCan('partnerAccount.read');
  const funding = useQuery<AccountFunding>({
    queryKey: ['account-funding', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}/account-funding`).then((r) => r.data.data ?? r.data),
    enabled: canRead,
    // What an account holds decides who can pay: never an old figure.
    refetchOnMount: 'always',
  });
  const [ticked, setTicked] = useState<string[] | null>(null);
  const partners = funding.data?.partners ?? [];
  const on = (p: (typeof partners)[number]) =>
    num(p.availableEgp) > 0 && (ticked ? ticked.includes(p.partnerUserId) : true);
  // In the cycle's order, as the server splits it, whatever order they were ticked in.
  const ids = partners.filter(on).map((p) => p.partnerUserId);
  const { shares } = splitAcrossPartners(egp ?? 0, 0, ids.length);
  const rows = partners.map((p) => {
    const at = ids.indexOf(p.partnerUserId);
    const share = at < 0 || egp === null ? null : shares[at];
    const has = num(p.availableEgp);
    return { id: p.partnerUserId, name: p.name, has, ticked: at >= 0, share, after: share === null ? null : cents(has - share) };
  });
  return {
    rows,
    ids,
    short: rows.find((r) => r.after !== null && r.after < 0) ?? null,
    loading: funding.isPending && canRead,
    failed: funding.isError,
    retry: () => void funding.refetch(),
    toggle: (id: string) => setTicked(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]),
  };
}

export type AccountsChoice = ReturnType<typeof useAccountsChoice>;

export function PayFromAccounts({ choice, egp, onChange }: { choice: AccountsChoice; egp: number | null; onChange?: () => void }) {
  const t = useTranslations('handovers');
  const ta = useTranslations('accounts');
  if (choice.failed) {
    return (
      <div data-testid="pay-from-accounts-failed" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{t('accountsNotLoaded')}</span>
        <button type="button" onClick={choice.retry} className={QUIET_BUTTON}>
          {ta('retry')}
        </button>
      </div>
    );
  }
  return (
    <div data-testid="pay-from-accounts" className="mt-2">
      <QtyList>
        {choice.loading
          ? [0, 1, 2].map((i) => (
              <li key={i} aria-hidden="true" className="flex items-center gap-3 px-3.5 py-3">
                <Skeleton className="size-[18px] shrink-0" />
                <span className="flex-1 space-y-1">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-32" />
                </span>
              </li>
            ))
          : choice.rows.map((r) => (
              <li key={r.id} data-testid="account-payer" className="flex items-center justify-between gap-3 px-3.5 py-3">
                <Checkbox
                  name="fromAccountsOf"
                  value={r.id}
                  className="min-w-0 flex-1 gap-3"
                  checked={r.ticked}
                  disabled={r.has <= 0}
                  onChange={() => {
                    choice.toggle(r.id);
                    onChange?.();
                  }}
                  label={
                    <span className="min-w-0">
                      <bdi className="block font-semibold [overflow-wrap:anywhere]">{r.name}</bdi>
                      <span data-testid="account-has" className="block text-xs text-muted-foreground">
                        {r.has > 0 ? t.rich('accountHas', { amount: () => <Money value={r.has} /> }) : t('accountEmpty')}
                      </span>
                    </span>
                  }
                />
                {r.ticked && r.share !== null && egp !== null && egp > 0 && (
                  <span className="shrink-0 text-end">
                    <span data-testid="account-pays" className="block text-sm font-semibold text-foreground tabular-nums">
                      <Money value={r.share} />
                    </span>
                    <span
                      data-testid={r.after! < 0 ? 'account-short' : 'account-left'}
                      className={cn('block text-xs', r.after! < 0 ? 'text-destructive' : 'text-muted-foreground')}
                    >
                      {t.rich(r.after! < 0 ? 'accountShort' : 'accountLeft', { amount: () => <Money value={Math.abs(r.after!)} /> })}
                    </span>
                  </span>
                )}
              </li>
            ))}
      </QtyList>
      <p data-testid="pay-from-accounts-hint" className="mt-1.5 text-xs text-muted-foreground">
        {t('accountsHint')}
      </p>
    </div>
  );
}
