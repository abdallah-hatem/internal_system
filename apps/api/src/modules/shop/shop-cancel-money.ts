import type {
  OfficeShopOrder,
  PublicShopOrder,
  ShopOrderStatus,
  ShopPaymentMethod,
} from '../../shared-contract/shop';

/**
 * What the partner answered about money as an order ended (BUSINESS_LOGIC §24).
 *
 * Cancelled (2026-12-24): a paid order's refund is in the books, its sale was
 * returned. A transfer still being checked was never recorded received, so
 * sending it back records no money either — but the partner says whether it
 * arrived and went back, and the buyer is told.
 *
 * Refused at the door (2026-12-26): whether the courier took the delivery fee.
 * Returned, whole or in part (2026-12-27): that the fee was given back too.
 *
 * The answer is a last line on the note in the order's history, read back here
 * and nowhere else.
 */
export type MoneyAnswer = NonNullable<
  OfficeShopOrder['history'][number]['money']
>;
export type CancelAnswer = Extract<MoneyAnswer, 'SENT_BACK' | 'NOT_ARRIVED'>;

const MARK: Record<MoneyAnswer, string> = {
  SENT_BACK: '[money-sent-back]',
  NOT_ARRIVED: '[money-not-arrived]',
  FEE_PAID: '[fee-paid]',
  FEE_NOT_OWED: '[fee-not-owed]',
  FEE_NOT_PAID: '[fee-not-paid]',
  FEE_GIVEN_BACK: '[fee-given-back]',
};
/** Which answers each ending has: a mark on any other status is only text. */
const ANSWERS: Partial<Record<ShopOrderStatus, readonly MoneyAnswer[]>> = {
  CANCELLED: ['SENT_BACK', 'NOT_ARRIVED'],
  RETURNED: ['FEE_PAID', 'FEE_NOT_OWED', 'FEE_NOT_PAID', 'FEE_GIVEN_BACK'],
  DELIVERED: ['FEE_GIVEN_BACK'],
};
const MARKS =
  /(\s*\n\[(?:money-sent-back|money-not-arrived|fee-paid|fee-not-owed|fee-not-paid|fee-given-back)\])+$/;

/** The note of an ending: the reason, and the partner's answer under it. A mark typed as a reason is not one. */
export function moneyNote(reason: string, answer: MoneyAnswer | null) {
  const typed = reason.replace(MARKS, '');
  return answer ? `${typed}\n${MARK[answer]}` : typed;
}

export function readMoneyNote(event: {
  status: ShopOrderStatus;
  note: string | null;
}): { note: string | null; money: MoneyAnswer | null } {
  const { status, note } = event;
  const money =
    ANSWERS[status]?.find((a) => note?.endsWith(`\n${MARK[a]}`)) ?? null;
  return { note: money ? note!.replace(MARKS, '') : note, money };
}

/** Refused at the door, and the courier took the delivery fee. */
export const refusedFeePaid = (order: {
  status: ShopOrderStatus;
  events: readonly { status: ShopOrderStatus; note: string | null }[];
}) =>
  order.status === 'RETURNED' &&
  order.events.some((e) => readMoneyNote(e).money === 'FEE_PAID');

/** What a buyer of a cancelled InstaPay order is told about money; null when there is nothing to say. */
export function cancelMoney(order: {
  status: ShopOrderStatus;
  paymentMethod: ShopPaymentMethod;
  saleOrderId: string | null;
  events: readonly { status: ShopOrderStatus; note: string | null }[];
}): PublicShopOrder['cancelMoney'] {
  if (order.status !== 'CANCELLED' || order.paymentMethod !== 'INSTAPAY') {
    return null;
  }
  // A sale means its money was recorded received, and cancelling recorded the refund.
  if (order.saleOrderId) return 'REFUNDED';
  return order.events.some((e) => readMoneyNote(e).money === 'SENT_BACK')
    ? 'SENT_BACK'
    : 'IF_SENT';
}
