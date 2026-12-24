import { shopDeliveryDays, type ShopConfig } from '@sf/shared';
import { toPiastres } from './money';

type Fee = ShopConfig['deliveryFees'][number];

/** The governorates that cost the same and take as long, together; the lowest price first, places in the office's order. */
export function deliveryGroups(fees: Fee[]) {
  const groups = new Map<string, { piastres: number; days: ReturnType<typeof shopDeliveryDays>; places: Fee[] }>();
  for (const fee of fees) {
    const [piastres, days] = [toPiastres(fee.feeEgp), shopDeliveryDays(fee.governorate)];
    const key = `${piastres} ${days.min}-${days.max}`;
    const group = groups.get(key);
    if (group) group.places.push(fee);
    else groups.set(key, { piastres, days, places: [fee] });
  }
  return [...groups.values()].sort((a, b) => a.piastres - b.piastres || a.days.min - b.days.min);
}
