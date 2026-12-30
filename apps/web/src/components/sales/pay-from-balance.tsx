'use client';

import { useTranslations } from 'next-intl';
import { EffectPanel, EffectRow } from '@/components/ui/form-parts';
import { Money } from '@/components/ui/money';
import { SwitchField } from '@/components/ui/popup-fields';
import { paidFromBalance, useMoneyText } from '@/lib/customer-balance';

/**
 * "Pay from his balance" (BUSINESS_LOGIC §7c, owner 2026-12-30), at the end of
 * a new order, of a saved draft and of "They're buying": on unless switched
 * off, with what the order comes to, what his balance pays, what he still owes
 * and what is left of his balance.
 *
 * Shown only when there is a balance to pay from. It previews; the server works
 * the same thing out again as it saves.
 */
export function PayFromBalance({
  totalCents,
  balanceCents,
  on,
  onChange,
  canPayRest,
  disabled,
}: {
  totalCents: number;
  balanceCents: number;
  on: boolean;
  onChange: (on: boolean) => void;
  /** Confirm & paid is offered beside it: say that it takes the rest in cash. */
  canPayRest?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations('customerBalance');
  const moneyText = useMoneyText();
  const { fromBalance, owes, left } = paidFromBalance(totalCents, balanceCents);
  const money = (cents: number) => <Money value={cents / 100} className="whitespace-nowrap" />;

  return (
    <div data-testid="pay-from-balance" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <SwitchField
        label={t('payFrom')}
        hint={t('hasWithUs', { amount: moneyText(balanceCents) })}
        checked={on}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid="pay-from-balance-switch"
      />
      {on && (
        <EffectPanel testId="pay-from-balance-figures" className="sm:min-h-0">
          <EffectRow label={t('orderTotal')} value={money(totalCents)} testId="balance-order-total" />
          <EffectRow label={t('fromBalance')} value={money(fromBalance)} tone="good" testId="balance-pays" />
          <EffectRow label={t('stillOwes')} value={money(owes)} tone={owes > 0 ? 'bad' : 'good'} rule testId="balance-still-owes" />
          <EffectRow label={t('balanceLeft')} value={money(left)} testId="balance-left" />
          {canPayRest && owes > 0 && (
            <p data-testid="balance-rest-in-cash" className="text-xs text-muted-foreground">
              {t('restInCash', { amount: moneyText(owes) })}
            </p>
          )}
        </EffectPanel>
      )}
    </div>
  );
}
