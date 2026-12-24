/**
 * A typed amount in pounds at the rate typed beside it, to the piastre, half
 * up — how the server turns an amount and its rate into pounds
 * (`toDecimalPlaces(2, ROUND_HALF_UP)`; the office app cannot import API
 * code). Null while either is missing or is not above zero, so a form never
 * shows a figure for something it could not send.
 */
export function egpAtRate(amount: string | number, rate: string | number): number | null {
  const a = Number(amount);
  const r = Number(rate);
  if (!(a > 0) || !(r > 0)) return null;
  const cents = a * r * 100;
  if (!Number.isFinite(cents)) return null;
  // 15 digits: 1.005 × 100 is 100.49999999999999 in a float, and would round down.
  return Math.round(Number(cents.toPrecision(15))) / 100;
}
