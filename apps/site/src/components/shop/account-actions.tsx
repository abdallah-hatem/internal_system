'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { useCart } from '@/lib/cart';
import { formatDay } from '@/lib/dates';
import { useMounted } from '@/lib/use-mounted';
import { clearShopSession, rememberOrderPhone } from '@/lib/session';
import type { History } from '@/lib/shop-auth';
import { Forward, Icon } from '@/components/ui/icons';
import { Money } from './money';
import { OrderNo } from './order-no';

export function GuestLink({ checkout }: { checkout: boolean }) {
  const t = useTranslations('account');
  const mounted = useMounted();
  const inCart = useCart((s) => s.lines.length > 0);
  const pay = checkout || (mounted && inCart);
  return (
    <Link className="btn btn-red w-full" href={pay ? '/checkout' : '/products'}>
      {t(pay ? 'guest' : 'browseGuest')} <Forward />
    </Link>
  );
}

export function SignOut({ checkout = false }: { checkout?: boolean }) {
  const t = useTranslations('account');
  const locale = useLocale();
  return (
    <form method="post" action={'/api/account/logout?locale=' + locale + (checkout ? '&next=checkout' : '')}
      onSubmit={clearShopSession}>
      <button data-stat="sign_out" className="min-h-11 text-sm font-bold text-red-tx underline underline-offset-4">
        {t(checkout ? 'switch' : 'logout')}
      </button>
    </form>
  );
}

export function OrderList({ orders }: Pick<History, 'orders'>) {
  const t = useTranslations('status');
  const locale = useLocale() as Locale;
  return (
    <ul className="divide-y divide-line">
      {orders.map((o) => (
        <li key={o.number}>
          <Link href={'/order/' + o.number} onClick={() => rememberOrderPhone(o.number, o.phone)}
            className="order-row py-4 hover:text-red-tx">
            <OrderNo className="font-bold">{o.number}</OrderNo>
            <span className="meta text-sm">
              <span className="day text-mut">{formatDay(o.createdAt, locale)}</span>
              <span className="st text-fg-2">{t(o.status)}</span>
            </span>
            <Money amount={o.total} /><Forward />
          </Link>
        </li>
      ))}
    </ul>
  );
}


const stages: Record<string, number> = {
  AWAITING_PAYMENT: 1, AWAITING_CONFIRMATION: 1, PAYMENT_SUBMITTED: 1,
  CONFIRMED: 2, PAID: 2, SHIPPED: 3,
};

export function ActiveOrder({ orders }: Pick<History, 'orders'>) {
  const t = useTranslations();
  const active = orders.find(order => stages[order.status] > 0);
  if (!active) return null;
  return (
    <section className="only-ph perf-panel active-order">
      <div className="perf-label">{t('performance.current')} · <OrderNo>{active.number}</OrderNo></div>
      <h2 className="disp">{t('status.' + active.status)}</h2>
      <Money amount={active.total} />
      <div className="perf-progress" aria-hidden="true">
        {[1, 2, 3, 4].map(n => <i key={n} data-on={n <= stages[active.status]} />)}
      </div>
      <Link href={'/order/' + active.number} onClick={() => rememberOrderPhone(active.number, active.phone)} className="btn btn-ghost">
        <Icon name="truck" />{t('performance.track')}<Forward />
      </Link>
    </section>
  );
}
