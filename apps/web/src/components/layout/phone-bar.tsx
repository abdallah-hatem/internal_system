'use client';

import { useState, type MouseEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Banknote, Plus, Ship, Tag, Users, type IconComponent } from '@/components/ui/icons';
import { phoneActionsFor, type PhoneActionKey } from '@/components/dashboard/dashboard-model';
import { Link } from '@/i18n/navigation';
import { useEscapeToClose } from '@/lib/use-escape-to-close';
import { isActiveHref, type NavItem } from './nav-model';

const ACTION_ICONS: Record<PhoneActionKey, IconComponent> = {
  newSale: Tag,
  recordPayment: Banknote,
  newCustomer: Users,
  newCycle: Ship,
};

/**
 * The phone's dock (owner, 2026-12-22, option A's bar): five places one tap
 * away on a dark bar floating over the page, the open one in red with its
 * name, and the add button beside it. Every other page is behind the menu
 * button in the header.
 *
 * The red moves at once, never faded (owner, same day). Below 360px the open
 * place keeps its icon only, so five 44px targets still fit.
 */
export function PhoneBar({
  items,
  icons,
  pathname,
  onTap,
  role,
}: {
  items: readonly NavItem[];
  icons: Record<string, IconComponent>;
  /** The page marked: the one just tapped, else the one open. */
  pathname: string;
  onTap: (event: MouseEvent, href: string) => void;
  role: string | undefined;
}) {
  const t = useTranslations('nav');
  const [adding, setAdding] = useState(false);
  const actions = phoneActionsFor(role);

  return (
    <>
      <nav
        aria-label={t('phoneBar')}
        data-testid="phone-bar"
        data-print-hide
        className="fixed inset-x-3 bottom-[calc(0.75rem+var(--phone-bar-inset))] z-30 flex gap-2 md:hidden"
      >
        <ul className="flex h-[60px] min-w-0 flex-1 items-center justify-between rounded-[22px] bg-[var(--phone-dock)] px-1.5 shadow-[0_10px_26px_-8px_rgb(0_0_0/0.6)] ring-1 ring-night-line ring-inset">
          {items.map((item) => {
            const Icon = icons[item.key];
            const active = isActiveHref(pathname, item.href);
            return (
              <li key={item.key} className="min-w-0">
                <Link
                  href={item.href}
                  prefetch
                  onClick={(event) => onTap(event, item.href)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-12 min-w-11 touch-manipulation select-none items-center justify-center gap-1.5 rounded-[16px] text-[13px] font-bold ${
                    active ? 'bg-night-red px-3 text-night-text max-[359px]:px-0' : 'text-night-soft active:text-night-text'
                  }`}
                >
                  {Icon && <Icon className="size-[22px] shrink-0" />}
                  <span className={active ? 'truncate max-[359px]:sr-only' : 'sr-only'}>
                    {t(`short.${item.key}` as never)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {actions.length > 0 && (
          <button
            type="button"
            data-testid="phone-add"
            aria-label={t('add')}
            aria-haspopup="dialog"
            aria-expanded={adding}
            onClick={() => setAdding(true)}
            className="flex size-[60px] shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-[22px] bg-night-red text-night-text shadow-[0_10px_24px_-8px_rgb(216_34_44/0.7)] active:scale-95"
          >
            <Plus className="size-6" />
          </button>
        )}
      </nav>
      {adding && <AddSheet actions={actions} onClose={() => setAdding(false)} />}
    </>
  );
}

/** What the add button opens: each line lands on the list that owns the form. */
function AddSheet({ actions, onClose }: { actions: ReturnType<typeof phoneActionsFor>; onClose: () => void }) {
  const t = useTranslations('nav');
  const td = useTranslations('dashboard');
  useEscapeToClose(onClose);
  return (
    <div data-print-hide className="md:hidden">
      <div data-testid="phone-add-scrim" className="fixed inset-0 z-[45] bg-night-scrim" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('addTitle')}
        data-testid="phone-add-sheet"
        className="phone-sheet-in fixed inset-x-0 bottom-0 z-50 rounded-t-[24px] bg-card px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] pt-3 text-card-foreground"
      >
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label={t('closeMenu')}
          className="mx-auto -mt-3 flex h-7 w-20 cursor-pointer items-center justify-center rounded-full"
        >
          <span aria-hidden="true" className="h-[5px] w-10 rounded-full bg-border" />
        </button>
        <h2 className="apex-heading mb-1 text-2xl font-extrabold">{t('addTitle')}</h2>
        <ul className="divide-y divide-border">
          {actions.map((action) => {
            const Icon = ACTION_ICONS[action.key];
            return (
              <li key={action.key}>
                <Link
                  href={action.href}
                  onClick={onClose}
                  data-testid={`phone-add-${action.key}`}
                  className="flex min-h-[60px] touch-manipulation items-center gap-3.5 text-base font-bold active:text-primary"
                >
                  <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
                  {td(`actions.${action.key}`)}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
