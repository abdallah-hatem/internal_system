import type {
  OfficeShopOrder,
  PublicShopOrder,
  ShopOrderStatus,
  ShopPaymentMethod,
} from '../../shared-contract/shop';

/**
 * What happened to the buyer's transfer when the order was cancelled
 * (BUSINESS_LOGIC §24, 2026-12-24).
 *
 * A paid order's refund is in the books: its sale was returned. A transfer
 * still being checked was never recorded received, so sending it back records
 * no money either — but the partner says whether it arrived and went back, and
 * the buyer is told. That answer is a last line on the cancellation's note in
 * the order's history, read back here and nowhere else.
 */
export type CancelAnswer = NonNullable<
  OfficeShopOrder['history'][number]['money']
>;

const MARK: Record<CancelAnswer, string> = {
  SENT_BACK: '[money-sent-back]',
  NOT_ARRIVED: '[money-not-arrived]',
};
const MARKS = /(\s*\n\[money-(?:sent-back|not-arrived)\])+$/;

/** The note of a cancellation: the reason, and the partner's answer under it. A mark typed as a reason is not one. */
export function cancelNote(reason: string, answer: CancelAnswer | null) {
  const typed = reason.replace(MARKS, '');
  return answer ? `${typed}\n${MARK[answer]}` : typed;
}

export function readCancelNote(event: {
  status: ShopOrderStatus;
  note: string | null;
}): { note: string | null; money: CancelAnswer | null } {
  if (event.status !== 'CANCELLED' || !event.note) {
    return { note: event.note, money: null };
  }
  const note = event.note.replace(MARKS, '');
  if (note === event.note) return { note, money: null };
  return {
    note,
    money: event.note.endsWith(MARK.SENT_BACK) ? 'SENT_BACK' : 'NOT_ARRIVED',
  };
}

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
  return order.events.some((e) => readCancelNote(e).money === 'SENT_BACK')
    ? 'SENT_BACK'
    : 'IF_SENT';
}
