'use client';

import { useTranslations } from 'next-intl';
import { Banknote, Plus, Ship } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { quickActionsFor, type QuickActionKey } from './dashboard-model';

const ICONS: Record<QuickActionKey, typeof Plus> = {
  newSale: Plus,
  recordPayment: Banknote,
  newCycle: Ship,
};

/** The quick-action tile's look — the first action is filled, the rest outlined. */
function quickActionClass(primary: boolean): string {
  return `inline-flex min-h-[42px] cursor-pointer touch-manipulation select-none items-center justify-center gap-2 rounded-[6px] px-4 text-sm font-bold transition-colors active:scale-[0.98] ${
    primary
      ? 'bg-primary text-primary-foreground hover:opacity-90'
      : 'border border-border bg-card text-card-foreground hover:bg-muted'
  }`;
}

/**
 * The things done most from the dashboard. Each one is a link to the list that
 * already owns the form, which opens it on arrival — the form is never copied
 * here. A role the API would refuse does not see the button.
 */
export function QuickActions({ role }: { role: string | undefined }) {
  const t = useTranslations('dashboard');
  const actions = quickActionsFor(role);
  if (actions.length === 0) return null;

  return (
    <nav aria-label={t('quickActions')} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {actions.map((action, i) => {
        const Icon = ICONS[action.key];
        return (
          <Link
            key={action.key}
            href={action.href}
            data-testid={`quick-action-${action.key}`}
            className={quickActionClass(i === 0)}
          >
            <Icon aria-hidden="true" className="size-4" />
            {t(`actions.${action.key}`)}
          </Link>
        );
      })}
    </nav>
  );
}
