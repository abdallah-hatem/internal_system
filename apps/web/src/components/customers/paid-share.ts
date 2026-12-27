/** Orders that are sales: a draft is not one yet, a cancelled one never was, and samples are not sold (§4). */
const SOLD = ['CONFIRMED', 'PARTIALLY_PAID', 'PAID', 'RETURNED'];

interface BoughtOrder {
  status: string;
  total: number | string;
  valueNowEgp?: string;
  outstanding: number | string;
  currency: string;
}

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);

/**
 * How much of what a customer bought is paid, as a percent with one decimal,
 * from the API's own figures: what each order is worth now (after returns and
 * price cuts) less what it still owes. Rounded down, so it never says 100
 * while something is owed. Null when nothing was bought, or when an order is
 * in another currency and cannot be added to the rest.
 */
export function paidShare(orders: readonly BoughtOrder[]): number | null {
  const sold = orders.filter((o) => SOLD.includes(o.status));
  if (sold.some((o) => o.currency !== 'EGP')) return null;
  const bought = sold.reduce((sum, o) => sum + cents(o.valueNowEgp ?? o.total), 0);
  const owed = sold.reduce((sum, o) => sum + cents(o.outstanding), 0);
  if (!(bought > 0)) return null;
  return Math.min(1000, Math.max(0, Math.floor(((bought - owed) * 1000) / bought))) / 10;
}
