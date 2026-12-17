import type { OfficeShopOrder } from '@/shared-contract/shop';
import type { ShopAction } from '@/lib/shop-orders';

/** The words on a button, under `onlineOrders.action`. Delivering a cash order is "Delivered — cash received". */
export function actionLabelKey(action: ShopAction, order: Pick<OfficeShopOrder, 'paymentMethod'>): string {
  switch (action) {
    case 'payment-received':
      return 'paymentReceived';
    case 'payment-not-found':
      return 'paymentNotFound';
    case 'deliver':
      return order.paymentMethod === 'COD' ? 'deliverCod' : 'deliver';
    default:
      return action;
  }
}
