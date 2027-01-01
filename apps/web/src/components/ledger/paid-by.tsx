'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Building2 } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';

/** The Paid by picker's "the business" — what it opens on, and sends as nothing (§9 "Paid by"). */
export const PAID_BY_BUSINESS = 'BUSINESS';

interface AccountHolder {
  partnerUserId: string;
  name: string;
  active: boolean;
}

/**
 * Who can have paid an expense: the business, or a core partner with an account, active ones only — the server
 * refuses anyone else (LEDGER_PAYER_NOT_PARTNER / _INACTIVE).
 */
export function usePaidBy(value: string) {
  const t = useTranslations('ledger');
  const canReadAccounts = useCan('partnerAccount.read');
  const { data: holders } = useQuery<AccountHolder[]>({
    queryKey: ['partner-accounts'],
    queryFn: () => api.get('/partner-accounts').then((r) => r.data.data ?? r.data),
    enabled: canReadAccounts,
  });
  const options = useMemo(
    () => [
      { value: PAID_BY_BUSINESS, label: t('paidByBusiness'), icon: Building2 },
      ...(Array.isArray(holders) ? holders : [])
        .filter((h) => h.active)
        .map((h) => ({ value: h.partnerUserId, label: h.name })),
    ],
    [holders, t],
  );
  const payerName = options.find((o) => o.value === value && value !== PAID_BY_BUSINESS)?.label;
  return { options, payerName };
}

/** "Paid by", on a new ledger entry and on a bill being paid: one field, so the two never differ. */
export function PaidByField({
  id,
  value,
  onChange,
  paidBy,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  paidBy: ReturnType<typeof usePaidBy>;
}) {
  const t = useTranslations('ledger');
  const tph = useTranslations('placeholders');
  return (
    <div data-ledger-paid-by>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {t('paidBy')}
      </label>
      <Select
        kind="person"
        id={id}
        name="paidBy"
        value={value}
        onChange={(v) => onChange(v || PAID_BY_BUSINESS)}
        placeholder={t('paidByBusiness')}
        searchPlaceholder={tph('searchPeople')}
        options={paidBy.options}
      />
      {paidBy.payerName && (
        <p data-testid="paid-by-hint" className="mt-1 text-xs text-muted-foreground">
          {t('paidByHint', { partner: paidBy.payerName })}
        </p>
      )}
    </div>
  );
}
