/**
 * What a purchase order's lines come to, by the server's own rule
 * (`purchaseLineTotal` and `purchaseOrderTotals` in the API's
 * `purchases.service.ts`, BUSINESS_LOGIC §15): quantity × unit price, less the
 * discount as a **percentage**, each line to the cent half up; the order is the
 * sum of its lines, and in pounds that sum at the order's rate, to the cent.
 *
 * Exact decimals, never floats: 1.005 × 100 is 100.49999999999999 in a float,
 * and a slip a cent away from the order it becomes is a wrong slip. For an
 * order being written only — a saved one carries its `lineTotal`s.
 */
export interface OrderLineTyped {
  /** As typed. Empty is nothing, as the form sends it. */
  qty: string;
  price: string;
  /** Percent, 0 to 100. */
  discount: string;
}

/** A plain decimal as a whole number of its smallest place: "12.50" is 1250 of 2 places. */
interface Dec {
  n: bigint;
  places: number;
}

const ZERO = BigInt(0);
const TEN = BigInt(10);
const pow10 = (e: number) => TEN ** BigInt(e);

function decimal(text: string): Dec | null {
  const clean = text.trim().replace(/,/g, '');
  if (clean === '') return { n: ZERO, places: 0 };
  const m = /^(-?)(\d*)\.?(\d*)$/.exec(clean);
  if (!m || (m[2] === '' && m[3] === '')) return null;
  const n = BigInt(m[2] + m[3]);
  return { n: m[1] ? -n : n, places: m[3].length };
}

/**
 * What is sent for a number as typed: empty is 0, separators are only for
 * reading, and what is not a plain number is NaN, which the server refuses.
 * The same reading as the totals, so the slip and the save cannot differ.
 */
export function typedNumber(text: string): number {
  return decimal(text) ? Number(text.trim().replace(/,/g, '')) : NaN;
}

/** A count or an amount, or null when the text is not one: a word, or below zero. */
function positive(text: string): Dec | null {
  const d = decimal(text);
  return d && d.n >= ZERO ? d : null;
}

/** To two places, half up. Only for what is not negative. */
function toCents({ n, places }: Dec): bigint {
  if (places <= 2) return n * pow10(2 - places);
  const unit = pow10(places - 2);
  return (n * BigInt(2) + unit) / (unit * BigInt(2));
}

function lineCents(line: OrderLineTyped): bigint | null {
  const qty = positive(line.qty);
  const price = positive(line.price);
  const discount = positive(line.discount);
  if (!qty || !price || !discount) return null;
  const kept = BigInt(100) * pow10(discount.places) - discount.n;
  // Over 100% the line would be worth less than nothing; the server refuses it.
  if (kept < ZERO) return null;
  return toCents({ n: qty.n * price.n * kept, places: qty.places + price.places + discount.places + 2 });
}

/** One line's total, or null when something on it is not a number the server would take. */
export function orderLineTotal(line: OrderLineTyped): number | null {
  const cents = lineCents(line);
  return cents === null ? null : Number(cents) / 100;
}

/**
 * The whole order. Null when any line is: a total that leaves one out is not
 * the order's. `egp` is null while there is no rate above zero.
 */
export function orderTotals(
  lines: OrderLineTyped[],
  rate: string,
): { total: number; egp: number | null; pieces: number } | null {
  let cents = ZERO;
  let thousandths = ZERO;
  for (const line of lines) {
    const one = lineCents(line);
    const qty = positive(line.qty);
    if (one === null || !qty) return null;
    cents += one;
    thousandths += qty.places <= 3 ? qty.n * pow10(3 - qty.places) : qty.n / pow10(qty.places - 3);
  }
  const fx = positive(rate);
  return {
    total: Number(cents) / 100,
    egp: fx && fx.n > ZERO ? Number(toCents({ n: cents * fx.n, places: 2 + fx.places })) / 100 : null,
    pieces: Number(thousandths) / 1000,
  };
}

/** What a saved order comes to: the sum of the totals the server stored. Null with no lines to add up. */
export function savedOrderTotal(items: { lineTotal: number | string }[] | null | undefined): number | null {
  if (!items || items.length === 0) return null;
  const cents = items.reduce((sum, item) => sum + Math.round(Number(item.lineTotal) * 100), 0);
  return Number.isFinite(cents) ? cents / 100 : null;
}
